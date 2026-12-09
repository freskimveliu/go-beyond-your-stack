import { EXTRA_PREREQUISITES } from "./catalog.ts";
import type { GapAnalysis, Transfer } from "./gap-analysis.ts";
import type { Goal } from "./goals.ts";
import { levelsClimbed, type Level } from "./levels.ts";
import type { SkillGraph } from "./skill-graph.ts";

/** Advice for one step, written by the coach (Claude, or the rule-based fallback). */
export interface StepGuidance {
  summary: string;
  /** How what the developer already knows maps onto this skill. */
  bridge: string | null;
  exercises: string[];
  /** Topics they can skim because they already know them. */
  skip: string[];
  /** "llm" when Claude wrote it, "rules" when the deterministic coach did. */
  source: "llm" | "rules";
}

export interface PathStep {
  /** Stable across re-plans: one step per skill. */
  id: string;
  skillId: number;
  skill: string;
  fromLevel: number;
  targetLevel: Level;
  estimatedHours: number;
  prerequisites: string[];
  transfer: Transfer | null;
  activities: string[];
  guidance: StepGuidance | null;
}

/** Who wrote the guidance: Claude, the rule-based fallback, or no one because the path has no steps. */
export type PersonalizationSource = "llm" | "fallback" | "none";

export interface Personalization {
  source: PersonalizationSource;
  model: string | null;
  /** Why the fallback was used (no_credentials, timeout, rate_limited, ...). Null otherwise. */
  reason: string | null;
}

/** For a path with nothing left to learn: there was nothing to tailor, so no coach was asked. */
export const NOT_PERSONALIZED: Personalization = { source: "none", model: null, reason: null };

export interface LearningPath {
  id: string;
  profileId: string;
  version: number;
  goal: { kind: Goal["kind"]; title: string };
  hoursPerWeek: number;
  totalHours: number;
  estimatedWeeks: number;
  steps: PathStep[];
  personalization: Personalization;
  createdAt: string;
}

export interface PlannedPath {
  steps: PathStep[];
  totalHours: number;
  estimatedWeeks: number;
}

export function stepIdFor(skillId: number): string {
  return `skill-${skillId}`;
}

/**
 * Orders the gaps so every step comes after the steps it depends on (parent
 * skills in the graph, plus the catalog's extra prerequisites). Among steps
 * that are ready at the same time, the goal's own order wins.
 */
export function planPath(analysis: GapAnalysis, graph: SkillGraph, hoursPerWeek: number): PlannedPath {
  const gapIds = new Set(analysis.gaps.map((gap) => gap.skillId));
  // Only prerequisites the developer still has to learn can hold a step back.
  const pending = analysis.gaps.map((gap) => ({
    gap,
    prerequisites: prerequisiteIds(gap.skillId, graph).filter((id) => gapIds.has(id)),
  }));

  const steps: PathStep[] = [];
  const placed = new Set<number>();
  while (pending.length > 0) {
    const ready = pending.findIndex(({ prerequisites }) => prerequisites.every((id) => placed.has(id)));
    // A cycle in hand-written prerequisites must not hang the planner: fall back to goal order.
    const [next] = pending.splice(Math.max(ready, 0), 1);
    if (!next) break;
    const { gap, prerequisites } = next;
    placed.add(gap.skillId);
    steps.push({
      id: stepIdFor(gap.skillId),
      skillId: gap.skillId,
      skill: gap.skill,
      fromLevel: gap.currentLevel,
      targetLevel: gap.targetLevel,
      estimatedHours: gap.estimatedHours,
      prerequisites: prerequisites.map(stepIdFor),
      transfer: gap.transfer,
      activities: activitiesFor(gap.skill, gap.currentLevel, gap.targetLevel),
      guidance: null,
    });
  }

  const totalHours = steps.reduce((sum, step) => sum + step.estimatedHours, 0);
  return { steps, totalHours, estimatedWeeks: weeksFor(totalHours, hoursPerWeek) };
}

export function weeksFor(hours: number, hoursPerWeek: number): number {
  return hours === 0 ? 0 : Math.ceil(hours / hoursPerWeek);
}

function prerequisiteIds(skillId: number, graph: SkillGraph): number[] {
  const skill = graph.require(skillId);
  const fromGraph = graph.ancestors(skillId).map((ancestor) => ancestor.id);
  const extra = (EXTRA_PREREQUISITES[skill.name] ?? []).map((name) => graph.requireByName(name).id);
  return [...new Set([...fromGraph, ...extra])];
}

const ACTIVITIES_BY_LEVEL: Record<Level, (skill: string) => string> = {
  1: (skill) => `Read the official getting-started guide for ${skill} and note what it is for.`,
  2: (skill) => `Follow a hands-on tutorial and build a small throwaway example with ${skill}.`,
  3: (skill) => `Build a small project that uses ${skill} end to end, following its style guide.`,
  4: (skill) => `Ship a real feature with ${skill}, with tests and review from someone experienced.`,
  5: (skill) => `Teach ${skill}: write up a pattern you use, or contribute to a project built on it.`,
};

/** One activity per level climbed, so a step from 2 → 4 gets the level 3 and 4 activities. */
export function activitiesFor(skill: string, fromLevel: number, targetLevel: Level): string[] {
  return levelsClimbed(fromLevel, targetLevel).map((level) => ACTIVITIES_BY_LEVEL[level](skill));
}
