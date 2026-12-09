import { readFileSync } from "node:fs";
import { z } from "zod";
import { UnknownSkillError } from "./errors.ts";

export interface Skill {
  readonly id: number;
  readonly name: string;
  readonly parentId: number | null;
}

const SkillFileSchema = z.array(
  z.object({
    id: z.number().int(),
    name: z.string().min(1),
    parent_id: z.number().int().nullable(),
  }),
);

export const DEFAULT_SKILLS_FILE = new URL("../../data/skills.json", import.meta.url);

/**
 * Read-only view of Proxify's skill taxonomy: a forest where each skill may
 * have one parent (TypeScript → JavaScript, Laravel → PHP).
 */
export class SkillGraph {
  readonly #byId = new Map<number, Skill>();
  readonly #byName = new Map<string, Skill>();
  readonly #children = new Map<number, Skill[]>();

  constructor(skills: Iterable<Skill>) {
    for (const skill of skills) {
      this.#byId.set(skill.id, skill);
      this.#byName.set(normalize(skill.name), skill);
    }
    for (const skill of this.#byId.values()) {
      if (skill.parentId === null) continue;
      const siblings = this.#children.get(skill.parentId) ?? [];
      siblings.push(skill);
      this.#children.set(skill.parentId, siblings);
    }
  }

  static fromFile(file: URL | string = DEFAULT_SKILLS_FILE): SkillGraph {
    const records = SkillFileSchema.parse(JSON.parse(readFileSync(file, "utf8")));
    return new SkillGraph(
      records.map(({ id, name, parent_id }) => ({ id, name, parentId: parent_id })),
    );
  }

  get size(): number {
    return this.#byId.size;
  }

  all(): Skill[] {
    return [...this.#byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  get(id: number): Skill | undefined {
    return this.#byId.get(id);
  }

  require(id: number): Skill {
    const skill = this.#byId.get(id);
    if (!skill) throw new UnknownSkillError(id);
    return skill;
  }

  findByName(name: string): Skill | undefined {
    return this.#byName.get(normalize(name));
  }

  requireByName(name: string): Skill {
    const skill = this.findByName(name);
    if (!skill) throw new UnknownSkillError(name);
    return skill;
  }

  children(id: number): Skill[] {
    return this.#children.get(id) ?? [];
  }

  /** Parent first, then grandparent, and so on. Stops on unknown parents and cycles. */
  ancestors(id: number): Skill[] {
    const result: Skill[] = [];
    const seen = new Set<number>([id]);
    let parentId = this.#byId.get(id)?.parentId ?? null;
    while (parentId !== null && !seen.has(parentId)) {
      const parent = this.#byId.get(parentId);
      if (!parent) break;
      result.push(parent);
      seen.add(parentId);
      parentId = parent.parentId;
    }
    return result;
  }

  isAncestor(ancestorId: number, of: number): boolean {
    return this.ancestors(of).some((skill) => skill.id === ancestorId);
  }
}

function normalize(name: string): string {
  return name.trim().toLowerCase();
}
