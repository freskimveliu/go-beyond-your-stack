// @ts-check
/**
 * Step 3: the learning path, the coach's advice for each step, and progress.
 *
 * @import {
 *   PathChange, PathStep, PathView, Personalization, StepGuidance, StepProgress,
 * } from "../../../src/http/api-types.ts"
 */
import { levelMeter } from "../components.js";
import { actionButton, busy, byId, closeOnBackdrop, el, guarded, icon, withCode } from "../dom.js";

/** Why the rule-based coach wrote the guidance, in words. Keys are the service's fallback reasons. */
const FALLBACK_REASONS = /** @type {Record<string, string>} */ ({
  llm_disabled: "LLM switched off",
  no_credentials: "no API credentials",
  rate_limited: "API rate limit hit",
  overloaded: "API overloaded",
  timeout: "LLM call timed out",
  network: "API unreachable",
  refusal: "model declined",
  truncated: "answer cut off",
  invalid_output: "answer unusable",
  bad_request: "request rejected",
  unexpected: "unexpected error",
});

const MARKER_TONES = {
  done: "bg-emerald-500 text-white ring-4 ring-emerald-50",
  next: "bg-indigo-600 text-white ring-4 ring-indigo-100",
  available: "bg-white text-slate-600 ring-1 ring-slate-300",
  blocked: "bg-slate-100 text-slate-400 ring-1 ring-slate-200",
};
const CARD_TONES = {
  done: "bg-slate-50/70 ring-1 ring-slate-200",
  next: "bg-white shadow-md ring-2 shadow-indigo-100 ring-indigo-500",
  available: "bg-white ring-1 ring-slate-200",
  blocked: "bg-white ring-1 ring-slate-200",
};

const meta = byId("path-meta", HTMLDivElement);
const replanButton = byId("replan", HTMLButtonElement);
const changeBanner = byId("change-banner", HTMLDivElement);
const doneNotice = byId("done-notice", HTMLDivElement);
const doneNoticeText = byId("done-notice-text", HTMLSpanElement);
const goalDialog = byId("goal-dialog", HTMLDialogElement);
const goalTitle = byId("goal-dialog-title", HTMLHeadingElement);
const goalText = byId("goal-dialog-text", HTMLParagraphElement);
const goalSkills = byId("goal-dialog-skills", HTMLUListElement);
const stats = byId("stats", HTMLDListElement);
const progressBar = byId("progress-bar", HTMLDivElement);
const progressSummary = byId("progress-summary", HTMLParagraphElement);
const steps = byId("steps", HTMLOListElement);
const backButton = byId("path-back", HTMLButtonElement);

const handlers = {
  /** @type {(stepId: string) => unknown} */
  complete: () => {},
};

/** Goals whose "goal reached" dialog was shown, so it opens once and not again on a redraw or re-plan. */
const celebrated = new Set();

/**
 * @param {{
 *   onBack: () => unknown,
 *   onReplan: () => Promise<unknown>,
 *   onComplete: (stepId: string) => unknown,
 *   onNextGoal: () => unknown,
 * }} options `onReplan` plans a new version of the same path, which asks the coach again and may take a while.
 */
export function mountPathStep({ onBack, onReplan, onComplete, onNextGoal }) {
  handlers.complete = onComplete;
  backButton.addEventListener("click", () => void guarded(onBack));
  closeOnBackdrop(goalDialog);
  byId("goal-dialog-close", HTMLButtonElement).addEventListener("click", () => goalDialog.close());
  byId("goal-dialog-next", HTMLButtonElement).addEventListener("click", () => {
    goalDialog.close();
    void guarded(onNextGoal);
  });
  const noticeButton = byId("done-notice-next", HTMLButtonElement);
  noticeButton.addEventListener("click", () => void guarded(onNextGoal, noticeButton));
  replanButton.addEventListener("click", () => {
    void guarded(() => busy(replanButton, "Asking the coach…", onReplan), replanButton);
  });
}

/**
 * @param {PathView} view A path that still matches the profile. A stale one is updated in step 2 first.
 * @param {PathChange | null} change What the last re-plan changed, to explain it once.
 */
export function renderPath(view, change) {
  const { path, progress } = view;

  const badge = personalizationBadge(path.personalization);
  meta.replaceChildren(el("span", {}, `Version ${path.version} · ${path.goal.title}`), ...(badge ? [badge] : []));
  changeBanner.hidden = change === null;
  changeBanner.textContent = change?.summary ?? "";
  renderGoalReached(view);

  stats.replaceChildren(
    statTile("Steps done", `${progress.doneSteps} of ${progress.totalSteps}`),
    statTile("Hours left", `${progress.remainingHours} h`),
    statTile("Weeks left", String(progress.remainingWeeks), `at ${path.hoursPerWeek} h a week`),
    statTile("Progress", `${progress.percent}%`),
  );
  progressBar.style.width = `${progress.percent}%`;
  progressSummary.textContent = progress.summary;

  const statusByStep = new Map(progress.steps.map((status) => [status.stepId, status]));
  steps.replaceChildren(
    ...path.steps.flatMap((step, index) => {
      const status = statusByStep.get(step.id);
      return status ? [stepItem(step, status, index)] : [];
    }),
  );
}

/** @param {Personalization} personalization */
function personalizationBadge(personalization) {
  // A path with no steps has no guidance, so there is no author to name.
  if (personalization.source === "none") return null;
  if (personalization.source === "llm") {
    return el(
      "span",
      { class: "pill bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" },
      icon("sparkle", "size-3.5"),
      `Personalized by ${personalization.model ?? "Claude"}`,
    );
  }
  const reason = personalization.reason ?? "unexpected";
  return el(
    "span",
    { class: "pill bg-amber-50 text-amber-800 ring-1 ring-amber-200", title: "The rule-based coach wrote this guidance." },
    icon("warning", "size-3.5"),
    `Rule-based guidance · ${FALLBACK_REASONS[reason] ?? reason}`,
  );
}

/**
 * @param {string} label
 * @param {string} value
 * @param {string} [note]
 */
function statTile(label, value, note) {
  return el(
    "div",
    { class: "rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200/60" },
    el("dt", { class: "text-xs font-medium text-slate-500" }, label),
    el(
      "dd",
      { class: "mt-1 flex flex-wrap items-baseline gap-x-1.5 text-2xl font-semibold tracking-tight text-slate-900" },
      value,
      note ? el("span", { class: "text-xs font-medium tracking-normal text-slate-400" }, note) : null,
    ),
  );
}

/**
 * One step of the timeline. Only the step to do next starts open, so the page
 * shows one thing to work on; the others open on demand.
 * @param {PathStep} step
 * @param {StepProgress} status
 * @param {number} index
 */
function stepItem(step, status, index) {
  const state = status.status;
  let marker = el("span", {}, String(index + 1));
  if (state === "done") marker = el("span", {}, icon("check"));
  if (state === "blocked") marker = el("span", {}, icon("lock"));

  return el(
    "li",
    { class: "relative pl-14 after:absolute after:top-14 after:-bottom-3 after:left-5 after:w-px after:bg-slate-200 last:after:hidden" },
    el(
      "span",
      { class: `absolute top-3 left-0 grid size-10 place-items-center rounded-full text-sm font-semibold ${MARKER_TONES[state]}` },
      marker,
    ),
    el(
      "details",
      { class: `group rounded-xl ${CARD_TONES[state]}`, open: state === "next" },
      el(
        "summary",
        { class: "flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl p-4 select-none focus-visible:outline-2 focus-visible:outline-indigo-500 [&::-webkit-details-marker]:hidden" },
        el(
          "div",
          { class: "min-w-0" },
          el(
            "h2",
            { class: state === "done" ? "font-semibold text-slate-500 line-through decoration-slate-300" : "font-semibold text-slate-900" },
            step.skill,
          ),
          el("div", { class: "mt-1" }, levelMeter(step.fromLevel, step.targetLevel)),
        ),
        el(
          "div",
          { class: "flex items-center gap-1.5" },
          statusPill(status),
          el("span", { class: "pill bg-slate-100 text-slate-700" }, icon("clock", "size-3.5"), `${step.estimatedHours} h`),
          icon("chevron", "size-4 text-slate-400 transition-transform group-open:rotate-90"),
        ),
      ),
      el("div", { class: "flex flex-col gap-4 px-4 pb-4" }, guidance(step.guidance), stepFooter(step, status)),
    ),
  );
}

/** @param {StepProgress} status */
function statusPill(status) {
  switch (status.status) {
    case "done":
      return el("span", { class: "pill bg-emerald-50 text-emerald-700" }, icon("check", "size-3.5"), "Done");
    case "next":
      return el("span", { class: "pill bg-indigo-50 text-indigo-700" }, "Up next");
    case "available":
      return el("span", { class: "pill bg-slate-100 text-slate-600" }, "Ready");
    case "blocked":
      return el("span", { class: "pill bg-amber-50 text-amber-800" }, icon("lock", "size-3.5"), "Locked");
  }
}

/** @param {StepGuidance | null} advice */
function guidance(advice) {
  if (!advice) return null;
  const fromLlm = advice.source === "llm";
  return el(
    "div",
    { class: "flex flex-col gap-3 border-t border-slate-100 pt-4 text-sm" },
    el(
      "p",
      { class: "flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-500 uppercase" },
      "Coach's advice",
      el(
        "span",
        { class: fromLlm ? "pill bg-emerald-50 text-emerald-700 normal-case" : "pill bg-slate-100 text-slate-500 normal-case" },
        fromLlm ? icon("sparkle", "size-3") : null,
        fromLlm ? "Claude" : "Rules",
      ),
    ),
    el("p", { class: "text-slate-700" }, withCode(advice.summary)),
    advice.bridge
      ? el(
          "div",
          { class: "flex gap-2.5 rounded-lg bg-indigo-50/70 p-3 text-indigo-950" },
          icon("bridge", "mt-0.5 size-4 text-indigo-500"),
          el("p", {}, el("span", { class: "font-semibold" }, "From what you know: "), withCode(advice.bridge)),
        )
      : null,
    advice.exercises.length > 0
      ? el(
          "div",
          {},
          el("p", { class: "mb-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase" }, "Practice"),
          el(
            "ul",
            { class: "flex flex-col gap-1.5" },
            advice.exercises.map((exercise) =>
              el("li", { class: "flex gap-2 text-slate-700" }, el("span", { class: "mt-2 size-1.5 shrink-0 rounded-full bg-indigo-400" }), el("span", {}, withCode(exercise))),
            ),
          ),
        )
      : null,
    advice.skip.length > 0
      ? el(
          "div",
          { class: "flex flex-wrap items-center gap-1.5" },
          el("span", { class: "text-xs font-semibold tracking-wide text-slate-500 uppercase" }, "Skim"),
          advice.skip.map((topic) => el("span", { class: "pill bg-amber-50 text-amber-800 ring-1 ring-amber-200" }, topic)),
        )
      : null,
  );
}

/**
 * @param {PathStep} step
 * @param {StepProgress} status
 */
function stepFooter(step, status) {
  if (status.completedAt) {
    const date = new Date(status.completedAt).toLocaleDateString(undefined, { dateStyle: "medium" });
    return el("p", { class: "text-xs font-medium text-emerald-700" }, `Completed on ${date}`);
  }
  if (status.status === "blocked") {
    return el("p", { class: "text-xs text-slate-500" }, `Opens once you finish ${status.waitingFor.join(" and ")}.`);
  }
  return el(
    "div",
    { class: "flex justify-end" },
    actionButton({ class: status.status === "next" ? "btn-primary" : "btn-secondary" }, [icon("check"), "Mark as done"], () =>
      handlers.complete(step.id),
    ),
  );
}

/**
 * When every step is done: a line on the path, and a dialog that opens once,
 * the first time this path is seen finished.
 * @param {PathView} view
 */
function renderGoalReached({ path, progress }) {
  doneNotice.hidden = progress.percent !== 100;
  if (doneNotice.hidden) return;

  const learned = path.steps.length > 0;
  const title = learned ? `Goal reached: ${path.goal.title}` : `You already meet ${path.goal.title}`;
  doneNoticeText.textContent = title;
  const goal = `${path.profileId}:${path.goal.kind}:${path.goal.title}`;
  if (celebrated.has(goal)) return;
  celebrated.add(goal);

  const hours = path.steps.reduce((sum, step) => sum + step.estimatedHours, 0);
  goalTitle.textContent = title;
  goalText.textContent = learned
    ? `You finished all ${path.steps.length} steps, about ${hours} h of learning. These skills are now on your profile at the target level:`
    : "Every target for this goal is already at the level it needs, so there's nothing to learn here.";
  goalSkills.replaceChildren(
    ...path.steps.map((step) =>
      el("li", { class: "pill bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" }, icon("check", "size-3.5"), `${step.skill} L${step.targetLevel}`),
    ),
  );
  if (!goalDialog.open) goalDialog.showModal();
}
