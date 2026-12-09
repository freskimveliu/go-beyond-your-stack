import { StepBlockedError, UnknownStepError } from "./errors.ts";
import type { GapAnalysis } from "./gap-analysis.ts";
import { weeksFor, type LearningPath, type PathStep } from "./learning-path.ts";
import type { Level } from "./levels.ts";

/** A skill the developer finished, at the level they reached. Keyed by skill so it survives re-plans. */
export interface Completion {
  skillId: number;
  level: Level;
  completedAt: string;
}

export type StepStatus = "done" | "next" | "available" | "blocked";

export interface StepProgress {
  stepId: string;
  skill: string;
  status: StepStatus;
  completedAt: string | null;
  /** Unfinished prerequisites, for blocked steps. */
  waitingFor: string[];
}

export interface ProgressReport {
  pathId: string;
  version: number;
  doneSteps: number;
  totalSteps: number;
  /** Share of the path's hours already done, 0–100. */
  percent: number;
  remainingHours: number;
  remainingWeeks: number;
  next: PathStep | null;
  steps: StepProgress[];
  summary: string;
}

export function completionFor(step: PathStep, completions: readonly Completion[]): Completion | undefined {
  return completions.find((c) => c.skillId === step.skillId && c.level >= step.targetLevel);
}

export function progressReport(path: LearningPath, completions: readonly Completion[]): ProgressReport {
  const done = new Set(path.steps.filter((step) => completionFor(step, completions)).map((step) => step.id));
  const skillByStep = new Map(path.steps.map((step) => [step.id, step.skill]));

  let next: PathStep | null = null;
  const steps = path.steps.map((step): StepProgress => {
    const completion = completionFor(step, completions);
    if (completion) {
      return { stepId: step.id, skill: step.skill, status: "done", completedAt: completion.completedAt, waitingFor: [] };
    }
    const waitingFor = step.prerequisites.filter((id) => !done.has(id)).map((id) => skillByStep.get(id) ?? id);
    let status: StepStatus = waitingFor.length > 0 ? "blocked" : "available";
    if (status === "available" && next === null) {
      next = step;
      status = "next";
    }
    return { stepId: step.id, skill: step.skill, status, completedAt: null, waitingFor };
  });

  const doneHours = path.steps.filter((step) => done.has(step.id)).reduce((sum, step) => sum + step.estimatedHours, 0);
  const remainingHours = path.totalHours - doneHours;
  const percent = path.totalHours === 0 ? 100 : Math.round((doneHours / path.totalHours) * 100);
  const remainingWeeks = weeksFor(remainingHours, path.hoursPerWeek);

  return {
    pathId: path.id,
    version: path.version,
    doneSteps: done.size,
    totalSteps: path.steps.length,
    percent,
    remainingHours,
    remainingWeeks,
    next,
    steps,
    summary: summarize(done.size, path, next, remainingHours, remainingWeeks, percent),
  };
}

function summarize(
  doneSteps: number,
  path: LearningPath,
  next: PathStep | null,
  remainingHours: number,
  remainingWeeks: number,
  percent: number,
): string {
  if (path.steps.length === 0) return "Nothing to learn for this goal: you already meet every target.";
  if (doneSteps === path.steps.length) return `Path complete: all ${doneSteps} steps done.`;
  const head = `${doneSteps} of ${path.steps.length} steps done (${percent}% of the hours).`;
  const nextPart = next ? ` Next: ${next.skill} to level ${next.targetLevel}, about ${next.estimatedHours} h.` : "";
  return `${head}${nextPart} About ${remainingHours} h left, roughly ${remainingWeeks} week(s) at ${path.hoursPerWeek} h/week.`;
}

/**
 * Returns the completion to record for a step. Throws when the step isn't in
 * this path, or when a prerequisite that is also on the path isn't finished yet.
 */
export function completeStep(
  path: LearningPath,
  stepId: string,
  completions: readonly Completion[],
  now: Date = new Date(),
): { step: PathStep; completion: Completion } {
  const step = path.steps.find((candidate) => candidate.id === stepId);
  if (!step) throw new UnknownStepError(stepId);
  const status = progressReport(path, completions).steps.find((candidate) => candidate.stepId === stepId);
  if (status?.status === "blocked") throw new StepBlockedError(step.skill, status.waitingFor);
  return { step, completion: { skillId: step.skillId, level: step.targetLevel, completedAt: now.toISOString() } };
}

/**
 * The finished steps of the previous version that the goal still needs. A re-plan keeps
 * them, marked done, so finishing work never sends progress back to 0%. A step stays while
 * the goal targets its skill and a completion reaches the level the goal asks for now.
 */
export function finishedStepsToKeep(
  previous: LearningPath | undefined,
  analysis: GapAnalysis,
  completions: readonly Completion[],
): PathStep[] {
  if (!previous) return [];
  const targets = new Map(analysis.met.map((target) => [target.skillId, target.targetLevel]));
  return previous.steps.filter((step) => {
    const target = targets.get(step.skillId);
    const completion = completionFor(step, completions);
    return target !== undefined && completion !== undefined && completion.level >= target;
  });
}

export interface PathChange {
  fromVersion: number;
  toVersion: number;
  added: string[];
  removed: string[];
  retargeted: { skill: string; fromLevel: Level; toLevel: Level }[];
  /** Skills from the old path whose finished work still counts. */
  keptProgress: string[];
  summary: string;
}

/** Explains what a re-plan changed, so the developer sees what happened to their path. */
export function diffPaths(previous: LearningPath, next: LearningPath, completions: readonly Completion[]): PathChange {
  const before = new Map(previous.steps.map((step) => [step.skillId, step]));
  const after = new Map(next.steps.map((step) => [step.skillId, step]));

  const finished = new Set(completions.map((c) => c.skillId));
  const added = next.steps.filter((step) => !before.has(step.skillId)).map((step) => step.skill);
  // A finished step leaves the new path because the skill is now known: that's kept progress, not a drop.
  const removed = previous.steps
    .filter((step) => !after.has(step.skillId) && !finished.has(step.skillId))
    .map((step) => step.skill);
  const retargeted = next.steps.flatMap((step) => {
    const old = before.get(step.skillId);
    return old && old.targetLevel !== step.targetLevel
      ? [{ skill: step.skill, fromLevel: old.targetLevel, toLevel: step.targetLevel }]
      : [];
  });
  const keptProgress = previous.steps.filter((step) => finished.has(step.skillId)).map((step) => step.skill);

  const parts: string[] = [];
  if (added.length) parts.push(`added ${added.join(", ")}`);
  if (removed.length) parts.push(`dropped ${removed.join(", ")}`);
  if (retargeted.length) parts.push(`changed target level for ${retargeted.map((r) => r.skill).join(", ")}`);
  if (keptProgress.length) parts.push(`kept your finished work on ${keptProgress.join(", ")}`);
  const summary = parts.length
    ? `Path v${next.version} ${parts.join("; ")}.`
    : `Path v${next.version} has the same steps as v${previous.version}.`;

  return { fromVersion: previous.version, toVersion: next.version, added, removed, retargeted, keptProgress, summary };
}
