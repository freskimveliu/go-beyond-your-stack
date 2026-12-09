import { SkillGraph } from "../src/domain/skill-graph.ts";
import type { Level } from "../src/domain/levels.ts";
import type { SkillLevel } from "../src/domain/profile.ts";

export const graph = SkillGraph.fromFile();

export function id(name: string): number {
  return graph.requireByName(name).id;
}

/** `skills({ PHP: 5, Laravel: 4 })` → SkillLevel[] using real ids from the graph. */
export function skills(levels: Record<string, Level>): SkillLevel[] {
  return Object.entries(levels).map(([name, level]) => ({ skillId: id(name), level }));
}
