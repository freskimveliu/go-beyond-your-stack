import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Coach, CoachContext } from "./agent/coach.ts";
import { NotFoundError } from "./domain/errors.ts";
import { analyzeGaps, type GapAnalysis } from "./domain/gap-analysis.ts";
import { dedupeTargets, resolveGoal } from "./domain/goals.ts";
import { NOT_PERSONALIZED, planPath, weeksFor, type LearningPath, type PathStep } from "./domain/learning-path.ts";
import {
  raiseSkill,
  skillLevels,
  type GapOverrides,
  type Profile,
  type ProfileInput,
  type ProfilePatch,
  type SkillLevel,
} from "./domain/profile.ts";
import {
  completeStep,
  diffPaths,
  finishedStepsToKeep,
  progressReport,
  type PathChange,
  type ProgressReport,
} from "./domain/progress.ts";
import type { SkillGraph } from "./domain/skill-graph.ts";
import type { Store } from "./storage/store.ts";

export interface PathView {
  path: LearningPath;
  progress: ProgressReport;
  /** True when the profile changed since this path was planned, so a re-plan would differ. */
  stale: boolean;
}

export interface Clock {
  now(): Date;
}

const noOverrides = (): GapOverrides => ({ added: [], removed: [] });

/**
 * Use cases: each method loads what it needs, runs domain logic, and saves the result.
 * Input arrives already validated: the HTTP layer parses it with the domain's schemas.
 */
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
    const now = this.#clock.now().toISOString();
    const profile: Profile = {
      id: randomUUID(),
      name: input.name,
      yearsExperience: input.yearsExperience,
      hoursPerWeek: input.hoursPerWeek,
      skills: this.#validSkills(input.skills),
      goal: resolveGoal(input.goal, this.#graph),
      gapOverrides: noOverrides(),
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

  updateProfile(id: string, changes: ProfilePatch): Profile {
    const current = this.getProfile(id);
    const goal = changes.goal ? resolveGoal(changes.goal, this.#graph) : current.goal;
    // Gap edits belong to the goal they were made for, so a different goal starts without them.
    const goalChanged = !isDeepStrictEqual(goal.input, current.goal.input);
    const kept = goalChanged ? noOverrides() : current.gapOverrides;
    const removed = changes.gapOverrides?.removed ?? kept.removed;
    for (const skillId of removed) this.#graph.require(skillId);

    const updated: Profile = {
      ...current,
      name: changes.name ?? current.name,
      yearsExperience: changes.yearsExperience ?? current.yearsExperience,
      hoursPerWeek: changes.hoursPerWeek ?? current.hoursPerWeek,
      skills: changes.skills ? this.#validSkills(changes.skills) : current.skills,
      goal,
      gapOverrides: { added: this.#validSkills(changes.gapOverrides?.added ?? kept.added), removed: [...removed] },
      updatedAt: this.#clock.now().toISOString(),
    };
    this.#store.transaction(() => {
      this.#store.saveProfile(updated);
      if (changes.skills) this.#voidLoweredCompletions(updated);
    });
    return updated;
  }

  /** Removes the profile with its path versions and completions. */
  deleteProfile(id: string): void {
    if (!this.#store.deleteProfile(id)) throw new NotFoundError("Profile", id);
  }

  gaps(profileId: string): GapAnalysis {
    return analyzeGaps(this.getProfile(profileId), this.#graph);
  }

  /** Plans a new path version, asks the coach to personalize it, and explains what changed. */
  async planPath(profileId: string): Promise<PathView & { change: PathChange | null }> {
    const profile = this.getProfile(profileId);
    const analysis = analyzeGaps(profile, this.#graph);
    const planned = planPath(analysis, this.#graph, profile.hoursPerWeek);
    // When nothing is left to learn, no coach is asked.
    const { guidance, personalization } =
      planned.steps.length > 0
        ? await this.#coach.personalize(planned.steps, this.#coachContext(profile))
        : { guidance: {}, personalization: NOT_PERSONALIZED };

    // Read after the coach answers: another plan may have been saved while it was thinking.
    const previous = this.#store.latestPath(profileId);
    const completions = this.#store.completions(profileId);
    // Finished steps come first, with the advice they had: they are behind the developer.
    const steps = [
      ...finishedStepsToKeep(previous, analysis, completions),
      ...planned.steps.map((step) => ({ ...step, guidance: guidance[step.id] ?? null })),
    ];
    const totalHours = steps.reduce((sum, step) => sum + step.estimatedHours, 0);
    const path: LearningPath = {
      id: randomUUID(),
      profileId,
      version: (previous?.version ?? 0) + 1,
      goal: { kind: profile.goal.kind, title: profile.goal.title },
      hoursPerWeek: profile.hoursPerWeek,
      totalHours,
      estimatedWeeks: weeksFor(totalHours, profile.hoursPerWeek),
      steps,
      personalization,
      createdAt: this.#clock.now().toISOString(),
    };
    this.#store.savePath(path);

    return {
      path,
      progress: progressReport(path, completions),
      stale: false,
      change: previous ? diffPaths(previous, path, completions) : null,
    };
  }

  currentPath(profileId: string): PathView {
    const { profile, path } = this.#profileWithPath(profileId);
    const progress = progressReport(path, this.#store.completions(profileId));
    return { path, progress, stale: this.#isStale(profile, path, progress) };
  }

  /** Marks a step done: records the completion and raises the skill on the profile, atomically. */
  completeStep(profileId: string, stepId: string): PathView & { completed: PathStep } {
    const { profile, path } = this.#profileWithPath(profileId);
    const { step, completion } = completeStep(path, stepId, this.#store.completions(profileId), this.#clock.now());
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

  #profileWithPath(profileId: string): { profile: Profile; path: LearningPath } {
    const profile = this.getProfile(profileId);
    const path = this.#store.latestPath(profileId);
    if (!path) throw new NotFoundError("Learning path for profile", profileId);
    return { profile, path };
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
