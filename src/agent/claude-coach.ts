import Anthropic, { type ClientOptions } from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import type { PathStep, StepGuidance } from "../domain/learning-path.ts";
import { LEVEL_LABELS } from "../domain/levels.ts";
import type { Coach, CoachContext, CoachResult } from "./coach.ts";
import { LlmFailure } from "./failure.ts";
import { ruleGuidance } from "./rule-based-coach.ts";

/** The shape Claude must answer in. Length limits are applied after parsing, not in the schema. */
const GuidanceOutputSchema = z.object({
  steps: z.array(
    z.object({
      stepId: z.string(),
      summary: z.string(),
      bridge: z.string().nullable(),
      exercises: z.array(z.string()),
      skip: z.array(z.string()),
    }),
  ),
});
type GuidanceOutput = z.infer<typeof GuidanceOutputSchema>;

export type Effort = "low" | "medium" | "high";

export interface ClaudeCoachOptions {
  model: string;
  timeoutMs: number;
  effort?: Effort;
  /**
   * Overrides for the SDK client. Tests use them to swap the HTTP layer; credentials
   * otherwise come from the environment. Timeout and retries stay the coach's own.
   */
  client?: Pick<ClientOptions, "apiKey" | "fetch">;
}

const SYSTEM_PROMPT = `You are a senior engineer coaching an experienced developer who is moving into a stack they don't know yet.
You receive their current skills and a learning path that is already planned: the steps, their order and the hours are fixed. Your job is to make each step specific to this developer.

For every step, write:
- summary: one or two sentences on what to focus on in this step and why it matters for their goal.
- bridge: map concepts they already know onto this skill, naming the concrete equivalents (for example a framework feature they know and its counterpart in the new stack). Use null when nothing they know is related.
- exercises: two to four small, concrete exercises they can each finish in an evening, building toward the goal. Name real libraries and APIs; don't invent links.
- skip: topics they can skim because their background already covers them. Use an empty list when nothing applies.

Answer for every stepId you were given and no others. Be concrete and brief; no filler, no motivational phrases.`;

const LIMITS = { text: 600, exercises: 4, skip: 5 } as const;

/** The agent feature: Claude tailors each planned step to what the developer already knows. */
export class ClaudeCoach implements Coach {
  readonly #options: ClaudeCoachOptions;
  #client: Anthropic | undefined;

  constructor(options: ClaudeCoachOptions) {
    this.#options = options;
  }

  async personalize(steps: readonly PathStep[], context: CoachContext): Promise<CoachResult> {
    const model = this.#options.model;
    if (steps.length === 0) {
      return { guidance: {}, personalization: { source: "llm", model, reason: null } };
    }

    const format = betaZodOutputFormat(GuidanceOutputSchema);
    // `create` + `format.parse` rather than `messages.parse`: the latter throws a generic
    // parse error on refusals and truncated answers before stop_reason can be checked.
    const response = await this.#getClient().beta.messages.create({
      model,
      max_tokens: 16_000,
      system: SYSTEM_PROMPT,
      output_config: { effort: this.#options.effort ?? "low", format },
      // If the model declines, the API retries on a fallback model instead of failing the request.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{ role: "user", content: renderRequest(steps, context) }],
    });

    if (response.stop_reason === "refusal") {
      throw new LlmFailure("refusal", `The model declined (${response.stop_details?.category ?? "no category"}).`);
    }
    if (response.stop_reason === "max_tokens") {
      throw new LlmFailure("truncated", "The answer hit max_tokens before it was complete.");
    }

    const text = response.content.flatMap((block) => (block.type === "text" ? [block.text] : [])).join("");
    let output: GuidanceOutput;
    try {
      output = format.parse(text);
    } catch (error) {
      throw new LlmFailure("invalid_output", "The answer did not match the guidance schema.", { cause: error });
    }

    return {
      guidance: mergeGuidance(steps, context, output),
      personalization: { source: "llm", model: response.model, reason: null },
    };
  }

  #getClient(): Anthropic {
    // One attempt: a retry would make the developer wait up to twice the timeout
    // (or a 429's retry-after) before the rule-based guidance shows up.
    this.#client ??= new Anthropic({ ...this.#options.client, timeout: this.#options.timeoutMs, maxRetries: 0 });
    return this.#client;
  }
}

function renderRequest(steps: readonly PathStep[], context: CoachContext): string {
  const request = {
    developer: {
      yearsExperience: context.yearsExperience,
      knownSkills: context.knownSkills.map(({ skill, level }) => `${skill}: level ${level} (${LEVEL_LABELS[level]})`),
    },
    goal: context.goal,
    steps: steps.map((step) => ({
      stepId: step.id,
      skill: step.skill,
      fromLevel: step.fromLevel,
      targetLevel: step.targetLevel,
      estimatedHours: step.estimatedHours,
      relatedKnowledge: step.transfer?.reason ?? null,
    })),
  };
  return `Levels go from 1 (aware) to 5 (expert).\n\n${JSON.stringify(request, null, 2)}`;
}

/**
 * Keeps only usable guidance for steps we asked about and fills every other
 * step with rule-based guidance, marked as such. An answer with nothing usable
 * is a failure, so the path never claims Claude wrote advice that isn't there.
 */
export function mergeGuidance(
  steps: readonly PathStep[],
  context: CoachContext,
  output: GuidanceOutput,
): Record<string, StepGuidance> {
  const fromLlm = new Map<string, StepGuidance>();
  for (const entry of output.steps) {
    const guidance = usableGuidance(entry);
    if (guidance) fromLlm.set(entry.stepId, guidance);
  }
  if (!steps.some((step) => fromLlm.has(step.id))) {
    throw new LlmFailure("invalid_output", "The answer had no usable guidance for any of the requested steps.");
  }
  return Object.fromEntries(steps.map((step) => [step.id, fromLlm.get(step.id) ?? ruleGuidance(step, context)]));
}

/** Trims one entry of the answer to sane sizes. Null when it has no summary or no exercises. */
function usableGuidance(entry: GuidanceOutput["steps"][number]): StepGuidance | null {
  const clean = (text: string) => text.trim().slice(0, LIMITS.text);
  const list = (items: readonly string[], max: number) => items.map(clean).filter(Boolean).slice(0, max);
  const summary = clean(entry.summary);
  const exercises = list(entry.exercises, LIMITS.exercises);
  if (!summary || exercises.length === 0) return null;
  return {
    summary,
    bridge: entry.bridge?.trim() ? clean(entry.bridge) : null,
    exercises,
    skip: list(entry.skip, LIMITS.skip),
    source: "llm",
  };
}
