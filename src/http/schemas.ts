/**
 * The shapes this API answers with. Each one is checked against its domain type
 * at compile time (`satisfies`), and Fastify serializes responses through it, so
 * a field that isn't declared here never leaves the service.
 */
import { z } from "zod";
import type { GapAnalysis } from "../domain/gap-analysis.ts";
import { GoalInputSchema, GoalKindSchema, TargetSkillSchema } from "../domain/goals.ts";
import type { LearningPath, PathStep } from "../domain/learning-path.ts";
import { LevelSchema } from "../domain/levels.ts";
import { GapOverridesSchema, SkillLevelSchema, type Profile } from "../domain/profile.ts";
import type { PathChange, ProgressReport } from "../domain/progress.ts";
import type { Skill } from "../domain/skill-graph.ts";

const Id = z.uuid();
const Timestamp = z.iso.datetime();
const SkillId = z.number().int();
const GoalSummary = z.object({ kind: GoalKindSchema, title: z.string() });

export const ProfileParams = z.object({ profileId: Id });
export const StepParams = ProfileParams.extend({ stepId: z.string().regex(/^skill-\d+$/) });

export const ErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  details: z.array(z.unknown()).optional(),
});
export type ErrorBody = z.infer<typeof ErrorSchema>;

export const HealthSchema = z.object({ status: z.literal("ok") });

export const SkillSchema = z.object({
  id: SkillId,
  name: z.string(),
  parentId: SkillId.nullable(),
}) satisfies z.ZodType<Skill>;

export const RoleSchema = z.object({ id: z.string(), title: z.string() });

export const ProfileSchema = z.object({
  id: Id,
  name: z.string(),
  yearsExperience: z.number(),
  hoursPerWeek: z.number(),
  skills: z.array(SkillLevelSchema),
  goal: GoalSummary.extend({
    description: z.string().nullable(),
    targets: z.array(TargetSkillSchema),
    input: GoalInputSchema,
  }),
  gapOverrides: GapOverridesSchema,
  createdAt: Timestamp,
  updatedAt: Timestamp,
}) satisfies z.ZodType<Profile>;

export const ProfileSummarySchema = z.object({
  id: Id,
  name: z.string(),
  goal: z.string(),
  updatedAt: Timestamp,
});

const TransferSchema = z.object({
  fromSkillId: SkillId,
  fromSkill: z.string(),
  credit: z.number(),
  reason: z.string(),
});

export const GapAnalysisSchema = z.object({
  goal: GoalSummary,
  gaps: z.array(
    z.object({
      skillId: SkillId,
      skill: z.string(),
      currentLevel: z.number().int(),
      targetLevel: LevelSchema,
      origin: z.enum(["goal", "added"]),
      transfer: TransferSchema.nullable(),
      estimatedHours: z.number(),
    }),
  ),
  met: z.array(
    z.object({ skillId: SkillId, skill: z.string(), currentLevel: z.number().int(), targetLevel: LevelSchema }),
  ),
  removed: z.array(z.object({ skillId: SkillId, skill: z.string() })),
  totalHours: z.number(),
}) satisfies z.ZodType<GapAnalysis>;

const PathStepSchema = z.object({
  id: z.string(),
  skillId: SkillId,
  skill: z.string(),
  fromLevel: z.number().int(),
  targetLevel: LevelSchema,
  estimatedHours: z.number(),
  prerequisites: z.array(z.string()),
  transfer: TransferSchema.nullable(),
  activities: z.array(z.string()),
  guidance: z
    .object({
      summary: z.string(),
      bridge: z.string().nullable(),
      exercises: z.array(z.string()),
      skip: z.array(z.string()),
      source: z.enum(["llm", "rules"]),
    })
    .nullable(),
}) satisfies z.ZodType<PathStep>;

const LearningPathSchema = z.object({
  id: Id,
  profileId: Id,
  version: z.number().int(),
  goal: GoalSummary,
  hoursPerWeek: z.number(),
  totalHours: z.number(),
  estimatedWeeks: z.number(),
  steps: z.array(PathStepSchema),
  personalization: z.object({
    source: z.enum(["llm", "fallback", "none"]),
    model: z.string().nullable(),
    reason: z.string().nullable(),
  }),
  createdAt: Timestamp,
}) satisfies z.ZodType<LearningPath>;

const ProgressSchema = z.object({
  pathId: Id,
  version: z.number().int(),
  doneSteps: z.number().int(),
  totalSteps: z.number().int(),
  percent: z.number(),
  remainingHours: z.number(),
  remainingWeeks: z.number(),
  next: PathStepSchema.nullable(),
  steps: z.array(
    z.object({
      stepId: z.string(),
      skill: z.string(),
      status: z.enum(["done", "next", "available", "blocked"]),
      completedAt: Timestamp.nullable(),
      waitingFor: z.array(z.string()),
    }),
  ),
  summary: z.string(),
}) satisfies z.ZodType<ProgressReport>;

const PathChangeSchema = z.object({
  fromVersion: z.number().int(),
  toVersion: z.number().int(),
  added: z.array(z.string()),
  removed: z.array(z.string()),
  retargeted: z.array(z.object({ skill: z.string(), fromLevel: LevelSchema, toLevel: LevelSchema })),
  keptProgress: z.array(z.string()),
  summary: z.string(),
}) satisfies z.ZodType<PathChange>;

const Stale = z.boolean().describe("True when the profile changed since the path was planned.");

export const PathViewSchema = z.object({ path: LearningPathSchema, progress: ProgressSchema, stale: Stale });
export const PlannedPathSchema = PathViewSchema.extend({ change: PathChangeSchema.nullable() });
export const CompletedStepSchema = PathViewSchema.extend({ completed: PathStepSchema });
export const ProgressViewSchema = ProgressSchema.extend({ stale: Stale });
