import { z } from "zod";
import { ROLES, STACK_COMPANIONS } from "./catalog.ts";
import { UnknownRoleError } from "./errors.ts";
import { LevelSchema, type Level } from "./levels.ts";
import type { SkillGraph } from "./skill-graph.ts";

export const TargetSkillSchema = z.object({
  skillId: z.number().int(),
  level: LevelSchema,
});
export type TargetSkill = z.infer<typeof TargetSkillSchema>;

export const GoalKindSchema = z.enum(["role", "stack", "project"]);
export type GoalKind = z.infer<typeof GoalKindSchema>;

/** A goal after resolution: always an explicit list of target skills, so gap analysis stays deterministic. */
export interface Goal {
  kind: GoalKind;
  title: string;
  description: string | null;
  targets: TargetSkill[];
  /** What the developer chose, kept so a form can show it again and the goal can be re-resolved. */
  input: z.output<typeof GoalInputSchema>;
}

/** What a client sends: a role id, a stack (skill id), or a free-form project with chosen skills. */
export const GoalInputSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("role"), roleId: z.string().min(1) }),
  z.object({ kind: z.literal("stack"), skillId: z.number().int() }),
  z.object({
    kind: z.literal("project"),
    title: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).default(""),
    targets: z.array(TargetSkillSchema).min(1).max(30),
  }),
]);
export type GoalInput = z.input<typeof GoalInputSchema>;

const STACK_TARGET_LEVEL: Level = 3;

export function resolveGoal(input: GoalInput, graph: SkillGraph): Goal {
  const goal = GoalInputSchema.parse(input);
  switch (goal.kind) {
    case "role": {
      const role = ROLES.find((candidate) => candidate.id === goal.roleId);
      if (!role) throw new UnknownRoleError(goal.roleId);
      return {
        kind: "role",
        title: role.title,
        description: null,
        targets: role.skills.map(([name, level]) => ({ skillId: graph.requireByName(name).id, level })),
        input: goal,
      };
    }
    case "stack": {
      const skill = graph.require(goal.skillId);
      const targets = new Map<number, Level>();
      for (const ancestor of graph.ancestors(skill.id).reverse()) targets.set(ancestor.id, STACK_TARGET_LEVEL);
      targets.set(skill.id, STACK_TARGET_LEVEL);
      for (const [name, level] of STACK_COMPANIONS[skill.name] ?? []) {
        const companion = graph.requireByName(name);
        if (!targets.has(companion.id)) targets.set(companion.id, level);
      }
      return {
        kind: "stack",
        title: `Work in ${skill.name}`,
        description: null,
        targets: [...targets].map(([skillId, level]) => ({ skillId, level })),
        input: goal,
      };
    }
    case "project": {
      for (const target of goal.targets) graph.require(target.skillId);
      return {
        kind: "project",
        title: goal.title,
        description: goal.description || null,
        targets: dedupeTargets(goal.targets),
        input: goal,
      };
    }
  }
}

/** Keeps the first occurrence's position and the highest level asked for. */
export function dedupeTargets(targets: readonly TargetSkill[]): TargetSkill[] {
  const byId = new Map<number, TargetSkill>();
  for (const target of targets) {
    const existing = byId.get(target.skillId);
    if (!existing) byId.set(target.skillId, { ...target });
    else if (target.level > existing.level) existing.level = target.level;
  }
  return [...byId.values()];
}

export function listRoles(): { id: string; title: string }[] {
  return ROLES.map(({ id, title }) => ({ id, title }));
}
