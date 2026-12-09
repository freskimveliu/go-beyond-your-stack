import type { GoalKind } from "../domain/goals.ts";
import type { PathStep, Personalization, StepGuidance } from "../domain/learning-path.ts";
import type { Level } from "../domain/levels.ts";

/** What the coach may know about the developer. Deliberately no name or other personal data. */
export interface CoachContext {
  yearsExperience: number;
  knownSkills: { skill: string; level: Level }[];
  goal: { kind: GoalKind; title: string; description: string | null };
}

export interface CoachResult {
  /** Guidance by step id. Every step of the input gets an entry. */
  guidance: Record<string, StepGuidance>;
  personalization: Personalization;
}

/** Writes per-step advice for a planned path. The service only asks when the path has steps. */
export interface Coach {
  personalize(steps: readonly PathStep[], context: CoachContext): Promise<CoachResult>;
}
