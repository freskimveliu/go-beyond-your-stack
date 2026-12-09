// @ts-check
/**
 * Step 1: who the developer is, what they know and what they are aiming for.
 *
 * @import { Profile, ProfileInput, Role, SkillLevel } from "../../../src/http/api-types.ts"
 * @import { StepId } from "../wizard.js"
 */
import { skillFromInput, skillName, suggestSkills } from "../catalog.js";
import { mountCombobox } from "../combobox.js";
import { mountSkillPicker, renderChips, withSkill } from "../components.js";
import { byId, el, guarded, icon } from "../dom.js";

const form = byId("profile-form", HTMLFormElement);
const nameInput = byId("name", HTMLInputElement);
const yearsInput = byId("yearsExperience", HTMLInputElement);
const hoursInput = byId("hoursPerWeek", HTMLInputElement);
const skillList = byId("skill-list", HTMLUListElement);
const skillEmpty = byId("skill-empty", HTMLParagraphElement);
const goalField = byId("goal-field", HTMLDivElement);
const roleSelect = byId("role-select", HTMLSelectElement);
const stackInput = byId("stack-input", HTMLInputElement);
const projectTitle = byId("project-title", HTMLInputElement);
const projectDescription = byId("project-description", HTMLTextAreaElement);
const projectSkillList = byId("project-skill-list", HTMLUListElement);
const saveButton = byId("save-profile", HTMLButtonElement);

const knownPicker = mountSkillPicker({
  input: byId("skill-input", HTMLInputElement),
  level: byId("skill-level", HTMLSelectElement),
  button: byId("add-skill", HTMLButtonElement),
  onAdd: (skillId, level) => setKnown(withSkill(known, skillId, level)),
});
const projectPicker = mountSkillPicker({
  input: byId("project-skill-input", HTMLInputElement),
  level: byId("project-skill-level", HTMLSelectElement),
  button: byId("add-project-skill", HTMLButtonElement),
  onAdd: (skillId, level) => setProjectSkills(withSkill(projectSkills, skillId, level)),
});

/** The profile the form was filled from, or null for a new one. @type {Profile | null} */
let saved = null;
/** @type {SkillLevel[]} */
let known = [];
/** @type {SkillLevel[]} */
let projectSkills = [];
/** True once the form differs from `saved`. */
let dirty = false;

/** @type {(input: ProfileInput | null, next: StepId) => unknown} */
let save = () => {};
/** @type {() => void} */
let changed = () => {};

/**
 * @param {{
 *   roles: readonly Role[],
 *   onSave: (input: ProfileInput | null, next: StepId) => unknown,
 *   onDirtyChange: () => void,
 * }} options `onSave` gets the form's contents, or null when nothing changed, and the step to open next.
 *   `onDirtyChange` runs when the form gains or loses unsaved changes.
 */
export function mountProfileStep({ roles, onSave, onDirtyChange }) {
  save = onSave;
  changed = onDirtyChange;
  roleSelect.replaceChildren(...roles.map((role) => el("option", { value: role.id }, role.title)));

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    saveProfileThen("gaps");
  });
  mountCombobox(stackInput, { suggest: suggestSkills });
  for (const type of ["input", "change"]) {
    form.addEventListener(type, (event) => {
      // An "add a skill" row changes nothing until the skill is added.
      if (event.target instanceof Element && event.target.closest("[data-draft]")) return;
      setDirty(true);
    });
  }
  for (const radio of goalKinds()) radio.addEventListener("change", showGoalFields);
}

/** @param {Profile | null} profile The profile to edit, or null for an empty form. */
export function fillProfileForm(profile) {
  saved = profile;
  nameInput.value = profile?.name ?? "";
  yearsInput.value = String(profile?.yearsExperience ?? 5);
  hoursInput.value = String(profile?.hoursPerWeek ?? 5);
  known = profile ? [...profile.skills] : [];

  const goal = profile?.goal.input ?? null;
  for (const radio of goalKinds()) radio.checked = radio.value === (goal?.kind ?? "role");
  if (goal?.kind === "role") roleSelect.value = goal.roleId;
  else roleSelect.selectedIndex = 0;
  stackInput.value = goal?.kind === "stack" ? skillName(goal.skillId) : "";
  projectTitle.value = goal?.kind === "project" ? goal.title : "";
  projectDescription.value = goal?.kind === "project" ? goal.description : "";
  projectSkills = goal?.kind === "project" ? [...goal.targets] : [];

  knownPicker.clear();
  projectPicker.clear();
  renderSkills();
  showGoalFields();
  setDirty(false);
}

/** True when the form holds changes that haven't been saved. */
export function profileFormIsDirty() {
  return dirty;
}

/**
 * Checks the form and hands its contents to `onSave`, then on to `next`.
 * Does nothing but show the browser's own messages when a field is invalid.
 * @param {StepId} next
 */
export function saveProfileThen(next) {
  if (!form.reportValidity()) return;
  void guarded(async () => {
    // A skill typed but not added yet still counts.
    await knownPicker.flush();
    if (goalKind() === "project") await projectPicker.flush();
    await save(dirty || !saved ? readForm() : null, next);
  }, saveButton);
}

/** Draws attention to the goal, for a developer who finished their path and wants the next one. */
export function focusGoal() {
  goalField.scrollIntoView({ behavior: "smooth", block: "center" });
  goalField.classList.add("outline-4");
  window.setTimeout(() => goalField.classList.remove("outline-4"), 1800);
  const field = { role: roleSelect, stack: stackInput, project: projectTitle }[goalKind()];
  field.focus({ preventScroll: true });
}

function goalKinds() {
  return [...form.querySelectorAll('input[name="goalKind"]')].filter((node) => node instanceof HTMLInputElement);
}

/** @returns {ProfileInput["goal"]["kind"]} */
function goalKind() {
  const checked = goalKinds().find((radio) => radio.checked)?.value;
  return checked === "stack" || checked === "project" ? checked : "role";
}

/** Shows the fields of the chosen kind of goal, and requires only those. */
function showGoalFields() {
  const kind = goalKind();
  for (const block of form.querySelectorAll("[data-goal]")) {
    if (block instanceof HTMLElement) block.hidden = block.dataset.goal !== kind;
  }
  stackInput.required = kind === "stack";
  projectTitle.required = kind === "project";
}

/** @returns {ProfileInput["goal"]} */
function readGoal() {
  switch (goalKind()) {
    case "role":
      return { kind: "role", roleId: roleSelect.value };
    case "stack":
      return { kind: "stack", skillId: skillFromInput(stackInput).id };
    case "project":
      if (projectSkills.length === 0) throw new Error("Add at least one skill the project needs.");
      return {
        kind: "project",
        title: projectTitle.value.trim(),
        description: projectDescription.value.trim(),
        targets: projectSkills,
      };
  }
}

/** @returns {ProfileInput} */
function readForm() {
  return {
    name: nameInput.value.trim(),
    yearsExperience: yearsInput.valueAsNumber,
    hoursPerWeek: hoursInput.valueAsNumber,
    skills: known,
    goal: readGoal(),
  };
}

/** @param {SkillLevel[]} skills */
function setKnown(skills) {
  known = skills;
  renderSkills();
  setDirty(true);
}

/** @param {SkillLevel[]} skills */
function setProjectSkills(skills) {
  projectSkills = skills;
  renderSkills();
  setDirty(true);
}

function renderSkills() {
  /** @param {readonly SkillLevel[]} list @param {number} skillId */
  const without = (list, skillId) => list.filter((entry) => entry.skillId !== skillId);
  renderChips(skillList, known, (skillId) => setKnown(without(known, skillId)));
  renderChips(projectSkillList, projectSkills, (skillId) => setProjectSkills(without(projectSkills, skillId)));
  skillEmpty.hidden = known.length > 0;
}

/** @param {boolean} value */
function setDirty(value) {
  const was = dirty;
  dirty = value;
  saveButton.replaceChildren(saved && dirty ? "Save and continue" : "Continue", icon("arrow"));
  if (was !== dirty) changed();
}
