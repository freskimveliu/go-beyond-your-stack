// @ts-check
/**
 * Small pieces the three steps share.
 *
 * @import { Level, SkillLevel } from "../../src/http/api-types.ts"
 */
import { DEFAULT_LEVEL, fillLevelSelect, LEVEL_LABELS, LEVELS, parseLevel, skillFromInput, skillName, suggestSkills } from "./catalog.js";
import { mountCombobox } from "./combobox.js";
import { el, guarded, icon } from "./dom.js";

/**
 * Five segments: grey up to the current level, indigo for the levels still to climb.
 * @param {number} current
 * @param {Level} target
 */
export function levelMeter(current, target) {
  const segments = LEVELS.map((level) => {
    let tone = "bg-slate-200";
    if (level <= current) tone = "bg-slate-400";
    else if (level <= target) tone = "bg-indigo-500";
    return el("span", { class: `h-1.5 w-4 rounded-full ${tone}` });
  });
  return el(
    "span",
    { class: "flex items-center gap-3 text-xs text-slate-500" },
    el("span", { class: "flex items-center gap-0.5", "aria-hidden": true }, segments),
    `Level ${current} → ${target} · ${LEVEL_LABELS[target]}`,
  );
}

/**
 * The list with `skillId` set to `level`, replacing an earlier entry for the same skill.
 * @param {readonly SkillLevel[]} list
 * @param {number} skillId
 * @param {Level} level
 * @returns {SkillLevel[]}
 */
export function withSkill(list, skillId, level) {
  return [...list.filter((entry) => entry.skillId !== skillId), { skillId, level }];
}

/**
 * Shows skills as removable chips.
 * @param {HTMLElement} container
 * @param {readonly SkillLevel[]} skills
 * @param {(skillId: number) => void} onRemove
 */
export function renderChips(container, skills, onRemove) {
  container.replaceChildren(
    ...skills.map(({ skillId, level }) => {
      const name = skillName(skillId);
      const remove = el(
        "button",
        {
          type: "button",
          class: "grid size-5 cursor-pointer place-items-center rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-700",
          "aria-label": `Remove ${name}`,
        },
        icon("x", "size-3"),
      );
      remove.addEventListener("click", () => onRemove(skillId));
      return el(
        "li",
        { class: "chip" },
        name,
        el("span", { class: "text-slate-400", title: LEVEL_LABELS[level] }, `L${level}`),
        remove,
      );
    }),
  );
}

/**
 * Wires a "skill, level, add" row. The skill field searches the graph; the button,
 * or Enter on a chosen skill, adds it.
 * `flush` adds what is still typed in the field, so a skill isn't lost when the
 * developer moves on without pressing the button.
 * @param {{
 *   input: HTMLInputElement,
 *   level: HTMLSelectElement,
 *   button: HTMLButtonElement,
 *   onAdd: (skillId: number, level: Level) => unknown,
 * }} picker
 * @returns {{ flush: () => Promise<void>, clear: () => void }}
 */
export function mountSkillPicker({ input, level, button, onAdd }) {
  fillLevelSelect(level);
  async function add() {
    await onAdd(skillFromInput(input).id, parseLevel(level.value));
    input.value = "";
    // Back to the search field, ready for the next skill, after the Add button took focus.
    combobox.focus();
  }
  const combobox = mountCombobox(input, { suggest: suggestSkills, onCommit: () => void guarded(add, button) });
  button.addEventListener("click", () => void guarded(add, button));
  return {
    flush: async () => {
      if (input.value.trim()) await add();
    },
    clear: () => {
      input.value = "";
      level.value = String(DEFAULT_LEVEL);
    },
  };
}
