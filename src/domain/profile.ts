import { z } from "zod";
import { GoalInputSchema, TargetSkillSchema, type Goal } from "./goals.ts";
import { LevelSchema, type Level } from "./levels.ts";

export const SkillLevelSchema = z.object({
  skillId: z.number().int(),
  level: LevelSchema,
});
export type SkillLevel = z.infer<typeof SkillLevelSchema>;

/** Manual edits to the gap list: skills the developer adds on top of the goal, or drops from it. */
export const GapOverridesSchema = z.object({
  added: z.array(TargetSkillSchema).max(30),
  removed: z.array(z.number().int()).max(100),
});
export type GapOverrides = z.infer<typeof GapOverridesSchema>;

export interface Profile {
  id: string;
  name: string;
  yearsExperience: number;
  hoursPerWeek: number;
  skills: SkillLevel[];
  goal: Goal;
  gapOverrides: GapOverrides;
  createdAt: string;
  updatedAt: string;
}

export const ProfileInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  yearsExperience: z.number().min(0).max(60),
  hoursPerWeek: z.number().min(1).max(60).default(5),
  skills: z.array(SkillLevelSchema).max(100),
  goal: GoalInputSchema,
});
/** A validated request to create a profile. */
export type ProfileInput = z.infer<typeof ProfileInputSchema>;

/** Every field is optional. No defaults here: a field that isn't sent must stay as it is. */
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
export type ProfilePatch = z.infer<typeof ProfilePatchSchema>;

export function skillLevels(profile: { skills: readonly SkillLevel[] }): Map<number, Level> {
  return new Map(profile.skills.map((s) => [s.skillId, s.level]));
}

/** Sets a skill to at least `level`; never lowers an existing level. */
export function raiseSkill(skills: readonly SkillLevel[], skillId: number, level: Level): SkillLevel[] {
  const existing = skills.find((s) => s.skillId === skillId);
  if (!existing) return [...skills, { skillId, level }];
  if (existing.level >= level) return [...skills];
  return skills.map((s) => (s.skillId === skillId ? { skillId, level } : s));
}
