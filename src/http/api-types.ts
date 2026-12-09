/**
 * The API's shapes as types, inferred from the same schemas that serialize the
 * responses. The web UI in `public/js` is plain JavaScript checked by `tsc`
 * against these, so it can't read a field the API doesn't send.
 */
import type { z } from "zod";
import type {
  CompletedStepSchema,
  GapAnalysisSchema,
  PathViewSchema,
  PlannedPathSchema,
  ProfileSchema,
  ProfileSummarySchema,
  RoleSchema,
  SkillSchema,
} from "./schemas.ts";

export type { GoalInput } from "../domain/goals.ts";
export type { Level } from "../domain/levels.ts";
export type { GapOverrides, ProfileInput, ProfilePatch, SkillLevel } from "../domain/profile.ts";

export type Skill = z.infer<typeof SkillSchema>;
export type Role = z.infer<typeof RoleSchema>;
export type Profile = z.infer<typeof ProfileSchema>;
export type ProfileSummary = z.infer<typeof ProfileSummarySchema>;

export type GapAnalysis = z.infer<typeof GapAnalysisSchema>;
export type SkillGap = GapAnalysis["gaps"][number];

export type PathView = z.infer<typeof PathViewSchema>;
export type PlannedPath = z.infer<typeof PlannedPathSchema>;
export type CompletedStep = z.infer<typeof CompletedStepSchema>;
export type PathChange = NonNullable<PlannedPath["change"]>;
export type PathStep = PathView["path"]["steps"][number];
export type StepGuidance = NonNullable<PathStep["guidance"]>;
export type StepProgress = PathView["progress"]["steps"][number];
export type Personalization = PathView["path"]["personalization"];
