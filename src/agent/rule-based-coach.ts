import type { PathStep, StepGuidance } from "../domain/learning-path.ts";
import { LEVEL_LABELS } from "../domain/levels.ts";
import type { Coach, CoachContext, CoachResult } from "./coach.ts";
import type { LlmFailureReason } from "./failure.ts";

/** Deterministic guidance from the plan itself. Always available, used whenever the LLM isn't. */
export class RuleBasedCoach implements Coach {
  async personalize(steps: readonly PathStep[], context: CoachContext): Promise<CoachResult> {
    return this.personalizeBecause(steps, context, null);
  }

  personalizeBecause(steps: readonly PathStep[], context: CoachContext, reason: LlmFailureReason | null): CoachResult {
    return {
      guidance: Object.fromEntries(steps.map((step) => [step.id, ruleGuidance(step, context)])),
      personalization: { source: "fallback", model: null, reason },
    };
  }
}

export function ruleGuidance(step: PathStep, context: CoachContext): StepGuidance {
  const label = LEVEL_LABELS[step.targetLevel];
  return {
    summary: `Get ${step.skill} to level ${step.targetLevel} (${label}) for "${context.goal.title}". Plan about ${step.estimatedHours} h.`,
    bridge: step.transfer?.reason ?? null,
    exercises: step.activities,
    skip: step.transfer ? [`The basics you already know from ${step.transfer.fromSkill}`] : [],
    source: "rules",
  };
}
