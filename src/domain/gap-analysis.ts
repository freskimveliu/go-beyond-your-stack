import { ANCESTOR_MAX_CREDIT, CONCEPT_FAMILIES } from "./catalog.ts";
import { dedupeTargets, type Goal, type TargetSkill } from "./goals.ts";
import { LEVEL_LABELS, estimateHours, type Level } from "./levels.ts";
import { skillLevels, type GapOverrides, type SkillLevel } from "./profile.ts";
import type { SkillGraph } from "./skill-graph.ts";

/** Why part of a new skill is cheaper for this developer, and how much cheaper. */
export interface Transfer {
  fromSkillId: number;
  fromSkill: string;
  /** Share of the learning hours saved, 0–0.5. */
  credit: number;
  reason: string;
}

export interface SkillGap {
  skillId: number;
  skill: string;
  currentLevel: number;
  targetLevel: Level;
  origin: "goal" | "added";
  transfer: Transfer | null;
  estimatedHours: number;
}

export interface MetTarget {
  skillId: number;
  skill: string;
  currentLevel: number;
  targetLevel: Level;
}

export interface GapAnalysis {
  goal: { kind: Goal["kind"]; title: string };
  gaps: SkillGap[];
  met: MetTarget[];
  removed: { skillId: number; skill: string }[];
  totalHours: number;
}

export interface GapInput {
  skills: readonly SkillLevel[];
  goal: Goal;
  gapOverrides: GapOverrides;
}

/**
 * Compares the goal's target skills (plus manual additions, minus manual
 * removals) with what the developer knows, and prices each gap in hours.
 */
export function analyzeGaps(input: GapInput, graph: SkillGraph): GapAnalysis {
  const known = knownLevels(input, graph);
  const removed = new Set(input.gapOverrides.removed);
  const goalIds = new Set(input.goal.targets.map((t) => t.skillId));

  const targets: TargetSkill[] = dedupeTargets([...input.goal.targets, ...input.gapOverrides.added]);

  const gaps: SkillGap[] = [];
  const met: MetTarget[] = [];
  for (const target of targets) {
    if (removed.has(target.skillId)) continue;
    const skill = graph.require(target.skillId);
    const currentLevel = known.get(skill.id) ?? 0;
    if (currentLevel >= target.level) {
      met.push({ skillId: skill.id, skill: skill.name, currentLevel, targetLevel: target.level });
      continue;
    }
    const transfer = findTransfer(skill.id, known, graph);
    gaps.push({
      skillId: skill.id,
      skill: skill.name,
      currentLevel,
      targetLevel: target.level,
      origin: goalIds.has(skill.id) ? "goal" : "added",
      transfer,
      estimatedHours: estimateHours(currentLevel, target.level, transfer?.credit ?? 0),
    });
  }

  return {
    goal: { kind: input.goal.kind, title: input.goal.title },
    gaps,
    met,
    removed: [...removed].flatMap((id) => {
      const skill = graph.get(id);
      return skill ? [{ skillId: id, skill: skill.name }] : [];
    }),
    totalHours: gaps.reduce((sum, gap) => sum + gap.estimatedHours, 0),
  };
}

/**
 * What the developer knows, including what their skills imply: using a skill at
 * some level takes its ancestors in the graph at that level too (MySQL → SQL,
 * React.js → JavaScript). A level the developer stated themselves is never changed.
 */
export function knownLevels(profile: { skills: readonly SkillLevel[] }, graph: SkillGraph): Map<number, Level> {
  const stated = skillLevels(profile);
  // Stated skills stay first, so they win ties when two skills transfer equally well.
  const known = new Map(stated);
  for (const [skillId, level] of stated) {
    for (const ancestor of graph.ancestors(skillId)) {
      if (stated.has(ancestor.id)) continue;
      if (level > (known.get(ancestor.id) ?? 0)) known.set(ancestor.id, level);
    }
  }
  return known;
}

/**
 * Finds the known skill that saves the most work on `skillId`: an ancestor in
 * the graph (JavaScript → TypeScript) or a member of the same concept family
 * (Laravel → Express.js). Credit scales with how well the developer knows it.
 */
export function findTransfer(skillId: number, known: ReadonlyMap<number, Level>, graph: SkillGraph): Transfer | null {
  const target = graph.require(skillId);
  let best: Transfer | null = null;

  const consider = (candidate: Transfer) => {
    if (!best || candidate.credit > best.credit) best = candidate;
  };

  for (const [knownId, level] of known) {
    if (knownId === skillId) continue;
    const source = graph.get(knownId);
    if (!source) continue;
    const label = LEVEL_LABELS[level];

    if (graph.isAncestor(knownId, skillId)) {
      consider({
        fromSkillId: knownId,
        fromSkill: source.name,
        credit: round2((ANCESTOR_MAX_CREDIT * level) / 5),
        reason: `${target.name} builds on ${source.name}, which you already know (${label}).`,
      });
    }

    for (const family of CONCEPT_FAMILIES) {
      if (!family.members.includes(target.name) || !family.members.includes(source.name)) continue;
      consider({
        fromSkillId: knownId,
        fromSkill: source.name,
        credit: round2((family.maxCredit * level) / 5),
        reason: `You know ${source.name} (${label}), so you can skim ${family.carriesOver} in ${target.name}.`,
      });
    }
  }
  return best;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
