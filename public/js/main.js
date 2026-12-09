// @ts-check
/**
 * Learning paths UI: plain ES modules, no framework and no build step.
 * This module owns the page's state and decides which step is on screen;
 * the modules in `views/` draw one step each and report what the developer did.
 *
 * @import { PathChange, PathView, Profile, ProfileInput } from "../../src/http/api-types.ts"
 * @import { OverridesChange } from "./views/gaps.js"
 * @import { StepId } from "./wizard.js"
 */
import * as api from "./api.js";
import { setSkills } from "./catalog.js";
import { guarded, notify } from "./dom.js";
import { mountSwitcher, renderSwitcher } from "./profile-switcher.js";
import { enhanceSelect } from "./select.js";
import { mountGapsStep, renderGaps } from "./views/gaps.js";
import { mountPathStep, renderPath } from "./views/path.js";
import { fillProfileForm, focusGoal, mountProfileStep, profileFormIsDirty, saveProfileThen } from "./views/profile.js";
import { mountStepper, showStep } from "./wizard.js";

/** The one profile on screen and what is known about its path. */
const state = {
  /** @type {Profile | null} */
  profile: null,
  /** The current path with its progress, or null until one is planned. @type {PathView | null} */
  view: null,
  /** What the last re-plan changed. @type {PathChange | null} */
  change: null,
  /** @type {StepId} */
  step: "profile",
  /** True after "Pick your next goal", until the profile is saved: the gaps and path on file are the old goal's. */
  choosingGoal: false,
};

function openProfileOrFail() {
  if (!state.profile) throw new Error("Create a profile first.");
  return state.profile;
}

/** True while step 1 holds a goal or edits that the gaps and path on file weren't made for. */
function editingProfile() {
  return state.step === "profile" && (state.choosingGoal || profileFormIsDirty());
}

/**
 * The gaps step opens once there is a profile. The path step opens once a path was planned
 * from the profile and gaps as they are now: after an edit it closes again until the path is
 * updated, so a plan is never shown next to a goal it wasn't made for. Pending edits in
 * step 1 close it too, because continuing saves them first.
 */
function reachableSteps() {
  /** @type {Set<StepId>} */
  const steps = new Set(["profile"]);
  if (state.profile) steps.add("gaps");
  if (state.view && !state.view.stale && !editingProfile()) steps.add("path");
  return steps;
}

/** A step is done once the one after it is open, unless step 1 has edits that will change what follows. */
function doneSteps() {
  /** @type {Set<StepId>} */
  const done = new Set();
  if (editingProfile()) return done;
  const reachable = reachableSteps();
  if (reachable.has("gaps")) done.add("profile");
  if (reachable.has("path")) done.add("gaps");
  return done;
}

/**
 * Draws a step with fresh data and puts it on screen. Falls back to the furthest open step before it.
 * @param {StepId} wanted
 */
async function show(wanted) {
  const reachable = reachableSteps();
  /** @type {StepId[]} */
  const candidates = [wanted, "gaps", "profile"];
  const step = candidates.find((candidate) => reachable.has(candidate)) ?? "profile";

  const { profile, view } = state;
  if (step === "gaps" && profile) {
    renderGaps(await api.getGaps(profile.id), view === null ? "none" : view.stale ? "stale" : "current");
  }
  if (step === "path" && view) renderPath(view, state.change);

  state.step = step;
  showStep(step, reachableSteps(), doneSteps());
  history.replaceState(null, "", profile ? `#${profile.id}/${step}` : location.pathname);
}

/**
 * A request to move between steps. Leaving the profile step with unsaved changes saves them first.
 * @param {StepId} step
 */
function goTo(step) {
  if (state.step === "profile" && step !== "profile" && profileFormIsDirty()) return saveProfileThen(step);
  return show(step);
}

/**
 * Loads a profile and opens the furthest step it has reached, or an empty form for null.
 * @param {string | null} id
 * @param {StepId} [step]
 */
async function openProfile(id, step) {
  const [profile, view, profiles] = await Promise.all([
    id ? api.getProfile(id) : null,
    id ? api.getPath(id) : null,
    api.listProfiles(),
  ]);
  Object.assign(state, { profile, view, change: null, choosingGoal: false });
  fillProfileForm(profile);
  renderSwitcher(profiles, profile?.id ?? null);
  await show(step ?? "path");
}

/**
 * @param {ProfileInput | null} input The form's contents, or null when nothing changed.
 * @param {StepId} next
 */
async function saveProfile(input, next) {
  state.choosingGoal = false;
  if (input) {
    const profile = state.profile ? await api.updateProfile(state.profile.id, input) : await api.createProfile(input);
    // The saved changes may have made the planned path stale.
    const [view, profiles] = await Promise.all([api.getPath(profile.id), api.listProfiles()]);
    Object.assign(state, { profile, view });
    fillProfileForm(profile);
    renderSwitcher(profiles, profile.id);
  }
  await show(next);
}

async function deleteProfile() {
  const profile = openProfileOrFail();
  await api.deleteProfile(profile.id);
  await openProfile(null);
  notify(`Deleted “${profile.name}”.`);
}

/** @param {OverridesChange} change */
async function editGaps(change) {
  const profile = openProfileOrFail();
  state.profile = await api.updateProfile(profile.id, { gapOverrides: change(profile.gapOverrides) });
  state.view = await api.getPath(profile.id);
  await show("gaps");
}

async function planPath() {
  const { change, ...view } = await api.planPath(openProfileOrFail().id);
  Object.assign(state, { view, change });
  await show("path");
}

/** @param {string} stepId */
async function completeStep(stepId) {
  const profile = openProfileOrFail();
  const { completed, ...view } = await api.completeStep(profile.id, stepId);
  // Finishing a step raises that skill on the profile, so the form has to follow.
  Object.assign(state, { view, change: null, profile: await api.getProfile(profile.id) });
  fillProfileForm(state.profile);
  await show("path");
  notify(`${completed.skill} is now level ${completed.targetLevel} on your profile.`);
}

/**
 * The profile id and step in the address bar, so a reload comes back to the same place.
 * @returns {{ id: string | null, step: StepId | undefined }}
 */
function fromLocation() {
  const [id = "", step] = location.hash.slice(1).split("/");
  return { id: id || null, step: step === "profile" || step === "gaps" || step === "path" ? step : undefined };
}

async function start() {
  for (const select of document.querySelectorAll("select")) enhanceSelect(select);
  const [skills, roles] = await Promise.all([api.listSkills(), api.listRoles()]);
  setSkills(skills);

  mountStepper((step) => void guarded(() => goTo(step)));
  mountSwitcher({ onSelect: (id) => openProfile(id), onDelete: deleteProfile });
  mountProfileStep({
    roles,
    onSave: saveProfile,
    onDirtyChange: () => showStep(state.step, reachableSteps(), doneSteps()),
  });
  mountGapsStep({
    onBack: () => goTo("profile"),
    onEdit: editGaps,
    onContinue: () => (reachableSteps().has("path") ? show("path") : planPath()),
  });
  mountPathStep({
    onBack: () => goTo("gaps"),
    onReplan: planPath,
    onComplete: completeStep,
    onNextGoal: async () => {
      state.choosingGoal = true;
      await show("profile");
      focusGoal();
    },
  });

  const { id, step } = fromLocation();
  try {
    await openProfile(id, step);
  } catch (error) {
    // The address may name a profile that was deleted since.
    if (!(error instanceof api.ApiError) || error.status !== 404) throw error;
    await openProfile(null);
  }
}

void guarded(start);
