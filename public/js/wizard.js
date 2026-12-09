// @ts-check
/** The three steps of the flow. Only one is on screen at a time. */
import { byId, el, icon } from "./dom.js";

/** @typedef {"profile" | "gaps" | "path"} StepId */

/** @type {readonly { id: StepId, label: string, hint: string }[]} */
const STEPS = [
  { id: "profile", label: "Profile", hint: "What you know and where you're going" },
  { id: "gaps", label: "Gaps", hint: "What's between you and the goal" },
  { id: "path", label: "Path", hint: "What to learn, in order" },
];

const TONES = {
  current: { item: "border-indigo-600", eyebrow: "text-indigo-600", label: "text-slate-900" },
  open: { item: "cursor-pointer border-indigo-200 hover:border-indigo-400", eyebrow: "text-slate-500", label: "text-slate-700" },
  locked: { item: "cursor-not-allowed border-slate-200", eyebrow: "text-slate-400", label: "text-slate-400" },
};

const stepper = byId("stepper", HTMLOListElement);

/** @type {(step: StepId) => void} */
let select = () => {};
/** @type {StepId | null} */
let shown = null;

/** @param {(step: StepId) => void} onSelect Called when the developer picks a step in the stepper. */
export function mountStepper(onSelect) {
  select = onSelect;
}

/**
 * Puts one step on screen and redraws the stepper.
 * @param {StepId} current
 * @param {ReadonlySet<StepId>} reachable Steps the developer can open now; the others are locked.
 */
export function showStep(current, reachable) {
  for (const section of document.querySelectorAll("[data-step]")) {
    if (section instanceof HTMLElement) section.hidden = section.dataset.step !== current;
  }
  stepper.replaceChildren(
    ...STEPS.map((step, index) => {
      const next = STEPS[index + 1];
      return stepperItem(step, index, {
        current: step.id === current,
        enabled: reachable.has(step.id),
        // A step is behind you once the one after it has opened.
        done: next !== undefined && reachable.has(next.id),
      });
    }),
  );
  if (shown === current) return;
  shown = current;
  window.scrollTo({ top: 0 });
  const heading = document.querySelector(`[data-step="${current}"] h1`);
  if (heading instanceof HTMLElement) heading.focus({ preventScroll: true });
}

/**
 * @param {{ id: StepId, label: string, hint: string }} step
 * @param {number} index
 * @param {{ current: boolean, enabled: boolean, done: boolean }} status
 */
function stepperItem(step, index, status) {
  const tone = TONES[status.current ? "current" : status.enabled ? "open" : "locked"];
  const button = el(
    "button",
    {
      type: "button",
      class: `flex w-full flex-col border-t-4 pt-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-indigo-500 ${tone.item}`,
      "aria-current": status.current && "step",
      disabled: !status.enabled,
    },
    el(
      "span",
      { class: `flex items-center gap-1.5 text-xs font-semibold tracking-wider uppercase ${tone.eyebrow}` },
      `Step ${index + 1}`,
      status.done ? icon("check", "size-3.5 text-emerald-600") : null,
      status.done ? el("span", { class: "sr-only" }, "(done)") : null,
    ),
    el("span", { class: `mt-0.5 text-sm font-semibold ${tone.label}` }, step.label),
    el("span", { class: "mt-0.5 hidden text-xs text-slate-500 sm:block" }, step.hint),
  );
  button.addEventListener("click", () => select(step.id));
  return el("li", {}, button);
}
