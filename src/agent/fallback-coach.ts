import type { PathStep } from "../domain/learning-path.ts";
import type { Coach, CoachContext, CoachResult } from "./coach.ts";
import { classifyLlmError } from "./failure.ts";
import { RuleBasedCoach } from "./rule-based-coach.ts";

export interface FailureLogger {
  warn(details: object, message: string): void;
}

/**
 * Tries the primary coach (Claude) and falls back to rules on any failure,
 * recording why, so a broken LLM call degrades the guidance instead of the request.
 */
export class FallbackCoach implements Coach {
  readonly #primary: Coach | null;
  readonly #fallback = new RuleBasedCoach();
  readonly #logger: FailureLogger | undefined;

  /** `primary: null` means the LLM is switched off (LLM_MODE=off). */
  constructor(primary: Coach | null, logger?: FailureLogger) {
    this.#primary = primary;
    this.#logger = logger;
  }

  async personalize(steps: readonly PathStep[], context: CoachContext): Promise<CoachResult> {
    if (!this.#primary) return this.#fallback.personalizeBecause(steps, context, "llm_disabled");
    try {
      return await this.#primary.personalize(steps, context);
    } catch (error) {
      const reason = classifyLlmError(error);
      this.#logger?.warn({ reason, err: error }, "LLM personalization failed; using rule-based guidance");
      return this.#fallback.personalizeBecause(steps, context, reason);
    }
  }
}
