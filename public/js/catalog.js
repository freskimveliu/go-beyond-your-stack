// @ts-check
/**
 * Reference data, loaded once when the page starts: the skill graph and the levels.
 *
 * @import { Level, Skill } from "../../src/http/api-types.ts"
 */
import { el } from "./dom.js";

/** @type {readonly Level[]} */
export const LEVELS = [1, 2, 3, 4, 5];

/** The level a "skill, level, add" row starts on. @type {Level} */
export const DEFAULT_LEVEL = 3;

/** @type {Record<Level, string>} */
export const LEVEL_LABELS = { 1: "aware", 2: "beginner", 3: "working", 4: "proficient", 5: "expert" };

/** @type {Map<number, Skill>} */
const byId = new Map();
/** @type {Map<string, Skill>} */
const byName = new Map();

/** @param {Skill[]} skills */
export function setSkills(skills) {
  for (const skill of skills) {
    byId.set(skill.id, skill);
    byName.set(skill.name.toLowerCase(), skill);
  }
}

/** @param {number} id */
export function skillName(id) {
  return byId.get(id)?.name ?? `Skill ${id}`;
}

/**
 * Skills whose name contains what was typed: names that start with it first, then the rest, each in A to Z order.
 * The note is the skill's parent in the graph, which tells apart names that look alike.
 * @param {string} query
 * @returns {{ label: string, note: string | null }[]}
 */
export function suggestSkills(query) {
  const typed = query.toLowerCase();
  return [...byId.values()]
    .map((skill) => ({ skill, at: skill.name.toLowerCase().indexOf(typed) }))
    .filter((match) => match.at >= 0)
    .sort((a, b) => Math.min(a.at, 1) - Math.min(b.at, 1) || a.skill.name.localeCompare(b.skill.name))
    .map(({ skill }) => ({ label: skill.name, note: skill.parentId === null ? null : skillName(skill.parentId) }));
}

/**
 * The skill typed into a field. Throws a message meant for the user when it isn't in the graph.
 * @param {HTMLInputElement} input
 * @returns {Skill}
 */
export function skillFromInput(input) {
  const typed = input.value.trim();
  const skill = byName.get(typed.toLowerCase());
  if (skill) return skill;
  input.focus();
  throw new Error(typed ? `“${typed}” isn't in the skill graph. Pick one from the list.` : "Pick a skill first.");
}

/**
 * @param {string} value
 * @returns {Level}
 */
export function parseLevel(value) {
  const level = LEVELS.find((candidate) => String(candidate) === value);
  if (level === undefined) throw new Error(`"${value}" is not a level.`);
  return level;
}

/** @param {HTMLSelectElement} select */
export function fillLevelSelect(select) {
  select.replaceChildren(...LEVELS.map((level) => el("option", { value: level }, `${level} · ${LEVEL_LABELS[level]}`)));
  select.value = String(DEFAULT_LEVEL);
}
