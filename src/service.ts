import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { Coach, CoachContext } from "./agent/coach.ts";
import { NotFoundError } from "./domain/errors.ts";
import { analyzeGaps, type GapAnalysis } from "./domain/gap-analysis.ts";
import { GoalInputSchema, dedupeTargets, resolveGoal } from "./domain/goals.ts";
import { planPath, type LearningPath, type PathStep } from "./domain/learning-path.ts";
import {
  GapOverridesSchema,
  ProfileInputSchema,
  SkillLevelSchema,
  raiseSkill,
  skillLevels,
  type Profile,
  type ProfileInput,
  type SkillLevel,
} from "./domain/profile.ts";
import {
  completeStep,
  diffPaths,
  progressReport,
  type PathChange,
  type ProgressReport,
} from "./domain/progress.ts";
import type { SkillGraph } from "./domain/skill-graph.ts";
import type { Store } from "./storage/store.ts";

export const ProfilePatchSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    yearsExperience: z.number().min(0).max(60),
    hoursPerWeek: z.number().min(1).max(60),
    skills: z.array(SkillLevelSchema).max(100),
    goal: GoalInputSchema,
    /** Either list can be sent alone; the other one is kept. */
    gapOverrides: GapOverridesSchema.partial(),
  })
  .partial();
export type ProfilePatch = z.input<typeof ProfilePatchSchema>;

export interface PathView {
  path: LearningPath;
  progress: ProgressReport;
  /** True when the profile changed since this path was planned, so a re-plan would differ. */
  stale: boolean;
}

export interface Clock {
  now(): Date;
}

/** Use cases: each method loads what it needs, runs domain logic, and saves the result. */
export class LearningService {
  readonly #store: Store;
  readonly #graph: SkillGraph;
  readonly #coach: Coach;
  readonly #clock: Clock;

  constructor(deps: { store: Store; graph: SkillGraph; coach: Coach; clock?: Clock }) {
    this.#store = deps.store;
    this.#graph = deps.graph;
    this.#coach = deps.coach;
    this.#clock = deps.clock ?? { now: () => new Date() };
  }

  createProfile(input: ProfileInput): Profile {
    const data = ProfileInputSchema.parse(input);
    const now = this.#clock.now().toISOString();
    const profile: Profile = {
      id: randomUUID(),
      name: data.name,
      yearsExperience: data.yearsExperience,
      hoursPerWeek: data.hoursPerWeek,
      skills: this.#validSkills(data.skills as SkillLevel[]),
      goal: resolveGoal(data.goal, this.#graph),
      gapOverrides: { added: [], removed: [] },
      createdAt: now,
      updatedAt: now,
    };
    this.#store.saveProfile(profile);
    return profile;
  }

  listProfiles(): Profile[] {
    return this.#store.listProfiles();
  }

  getProfile(id: string): Profile {
    const profile = this.#store.getProfile(id);
    if (!profile) throw new NotFoundError("Profile", id);
    return profile;
  }

  updateProfile(id: string, patch: ProfilePatch): Profile {
    const changes = ProfilePatchSchema.parse(patch);
    const current = this.getProfile(id);
    const goal = changes.goal ? resolveGoal(changes.goal, this.#graph) : current.goal;
    // Gap edits belong to the goal they were made for, so a different goal starts without them.
    const goalChanged = !isDeepStrictEqual(goal.input, current.goal.input);
    const kept = goalChanged ? { added: [], removed: [] } : current.gapOverrides;
    const updated: Profile = {
      ...current,
      ...(changes.name !== undefined && { name: changes.name }),
      ...(changes.yearsExperience !== undefined && { yearsExperience: changes.yearsExperience }),
      ...(changes.hoursPerWeek !== undefined && { hoursPerWeek: changes.hoursPerWeek }),
      ...(changes.skills && { skills: this.#validSkills(changes.skills as SkillLevel[]) }),
      goal,
      gapOverrides: {
        added: this.#validSkills((changes.gapOverrides?.added ?? kept.added) as SkillLevel[]),
        removed: (changes.gapOverrides?.removed ?? kept.removed).map((skillId) => this.#graph.require(skillId).id),
      },
      updatedAt: this.#clock.now().toISOString(),
    };
    this.#store.transaction(() => {
      this.#store.saveProfile(updated);
      if (changes.skills) this.#voidLoweredCompletions(updated);
    });
    return updated;
  }

  gaps(profileId: string): GapAnalysis {
    return analyzeGaps(this.getProfile(profileId), this.#graph);
  }

  /** Plans a new path version, asks the coach to personalize it, and explains what changed. */
  async planPath(profileId: string): Promise<{ path: LearningPath; progress: ProgressReport; change: PathChange | null }> {
    const profile = this.getProfile(profileId);
    const planned = planPath(analyzeGaps(profile, this.#graph), this.#graph, profile.hoursPerWeek);
    const { guidance, personalization } = await this.#coach.personalize(planned.steps, this.#coachContext(profile));

    const previous = this.#store.latestPath(profileId);
    const path: LearningPath = {
      id: randomUUID(),
      profileId,
      version: (previous?.version ?? 0) + 1,
      goal: { kind: profile.goal.kind, title: profile.goal.title },
      hoursPerWeek: profile.hoursPerWeek,
      ...planned,
      steps: planned.steps.map((step) => ({ ...step, guidance: guidance[step.id] ?? null })),
      personalization,
      createdAt: this.#clock.now().toISOString(),
    };
    this.#store.savePath(path);

    const completions = this.#store.completions(profileId);
    return {
      path,
      progress: progressReport(path, completions),
      change: previous ? diffPaths(previous, path, completions) : null,
    };
  }

  currentPath(profileId: string): PathView {
    const profile = this.getProfile(profileId);
    const path = this.#store.latestPath(profileId);
    if (!path) throw new NotFoundError("Learning path for profile", profileId);
    const completions = this.#store.completions(profileId);
    const progress = progressReport(path, completions);
    return { path, progress, stale: this.#isStale(profile, path, progress) };
  }

  /** Marks a step done: records the completion and raises the skill on the profile, atomically. */
  completeStep(profileId: string, stepId: string): PathView & { completed: PathStep } {
    const profile = this.getProfile(profileId);
    const path = this.#store.latestPath(profileId);
    if (!path) throw new NotFoundError("Learning path for profile", profileId);

    const { step, completion } = completeStep(path, stepId, this.#clock.now());
    this.#store.transaction(() => {
      this.#store.recordCompletion(profileId, completion);
      this.#store.saveProfile({
        ...profile,
        skills: raiseSkill(profile.skills, completion.skillId, completion.level),
        updatedAt: completion.completedAt,
      });
    });
    return { ...this.currentPath(profileId), completed: step };
  }

  /**
   * The profile is the source of truth for what the developer knows: a completion
   * only stands while the profile still states that level, so lowering a skill reopens its step.
   */
  #voidLoweredCompletions(profile: Profile): void {
    const stated = skillLevels(profile);
    for (const completion of this.#store.completions(profile.id)) {
      if ((stated.get(completion.skillId) ?? 0) < completion.level) {
        this.#store.deleteCompletion(profile.id, completion.skillId);
      }
    }
  }

  /** Rejects skills that aren't in the graph. A skill listed twice keeps its highest level. */
  #validSkills(skills: readonly SkillLevel[]): SkillLevel[] {
    for (const skill of skills) this.#graph.require(skill.skillId);
    return dedupeTargets(skills);
  }

  #coachContext(profile: Profile): CoachContext {
    return {
      yearsExperience: profile.yearsExperience,
      knownSkills: profile.skills.map((s) => ({ skill: this.#graph.require(s.skillId).name, level: s.level })),
      goal: { kind: profile.goal.kind, title: profile.goal.title, description: profile.goal.description },
    };
  }

  /**
   * Compares the steps still to do with what a fresh plan would contain: the same skills,
   * from the same starting level to the same target. Finished steps are ignored, because
   * finishing one raises the skill, which removes it from a fresh plan.
   */
  #isStale(profile: Profile, path: LearningPath, progress: ProgressReport): boolean {
    const fresh = planPath(analyzeGaps(profile, this.#graph), this.#graph, profile.hoursPerWeek);
    const done = new Set(progress.steps.filter((s) => s.status === "done").map((s) => s.stepId));
    const key = (step: PathStep) => `${step.id}:${step.fromLevel}>${step.targetLevel}`;
    const remaining = path.steps.filter((step) => !done.has(step.id)).map(key).sort();
    const planned = fresh.steps.map(key).sort();
    return path.hoursPerWeek !== profile.hoursPerWeek || remaining.join() !== planned.join();
  }
}
