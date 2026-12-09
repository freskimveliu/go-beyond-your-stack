// @ts-check
/**
 * Step 2: the skills between the developer and their goal, which they can edit.
 *
 * @import { GapAnalysis, GapOverrides, SkillGap } from "../../../src/http/api-types.ts"
 */
import { levelMeter, mountSkillPicker, withSkill } from "../components.js";
import { actionButton, busy, byId, el, guarded, icon } from "../dom.js";

/** How to turn the current gap edits into the next ones. @typedef {(current: GapOverrides) => GapOverrides} OverridesChange */

/** What the primary button does: plan a first path, update one the edits made stale, or just open it. */
const CONTINUE_LABELS = { none: "Plan my path", stale: "Update my path", current: "Continue to my path" };

const summary = byId("gaps-summary", HTMLParagraphElement);
const list = byId("gaps-list", HTMLUListElement);
const met = byId("gaps-met", HTMLDivElement);
const removed = byId("gaps-removed", HTMLDivElement);
const backButton = byId("gaps-back", HTMLButtonElement);
const continueButton = byId("gaps-continue", HTMLButtonElement);

/** @type {(change: OverridesChange) => unknown} */
let edit = () => {};

/**
 * @param {{
 *   onBack: () => unknown,
 *   onEdit: (change: OverridesChange) => unknown,
 *   onContinue: () => Promise<unknown>,
 * }} handlers `onContinue` plans the path when there is none or it is stale, so it may take a while.
 */
export function mountGapsStep({ onBack, onEdit, onContinue }) {
  edit = onEdit;
  mountSkillPicker({
    input: byId("gap-add-input", HTMLInputElement),
    level: byId("gap-add-level", HTMLSelectElement),
    button: byId("gap-add", HTMLButtonElement),
    onAdd: (skillId, level) =>
      edit((overrides) => ({
        added: withSkill(overrides.added, skillId, level),
        removed: overrides.removed.filter((id) => id !== skillId),
      })),
  });
  backButton.addEventListener("click", () => void guarded(onBack));
  continueButton.addEventListener("click", () => {
    const plans = continueButton.dataset.path !== "current";
    void guarded(() => (plans ? busy(continueButton, "Asking the coach…", onContinue) : onContinue()), continueButton);
  });
}

/**
 * @param {GapAnalysis} analysis
 * @param {keyof typeof CONTINUE_LABELS} path Whether a path exists and still matches these gaps.
 */
export function renderGaps(analysis, path) {
  const count = analysis.gaps.length;
  summary.replaceChildren(
    "To reach ",
    el("strong", { class: "font-semibold text-slate-900" }, analysis.goal.title),
    count === 0
      ? " there is nothing left to learn."
      : ` you have ${count} ${count === 1 ? "skill" : "skills"} to learn, about ${analysis.totalHours} hours of practice.`,
  );

  list.replaceChildren(
    ...(count > 0
      ? analysis.gaps.map(gapRow)
      : [el("li", { class: "py-8 text-center text-sm text-slate-500" }, "You already meet every target for this goal.")]),
  );

  met.replaceChildren(
    ...(analysis.met.length > 0
      ? [
          el("h2", { class: "section-label" }, "Already there"),
          el(
            "ul",
            { class: "mt-2 flex flex-wrap gap-1.5" },
            analysis.met.map((target) =>
              el(
                "li",
                { class: "pill bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" },
                icon("check", "size-3.5"),
                `${target.skill} L${target.currentLevel}`,
              ),
            ),
          ),
        ]
      : []),
  );
  met.hidden = analysis.met.length === 0;

  removed.replaceChildren(
    ...(analysis.removed.length > 0
      ? [
          el("h2", { class: "section-label" }, "Removed by you"),
          el("p", { class: "hint" }, "Select one to put it back."),
          el(
            "div",
            { class: "mt-2 flex flex-wrap gap-1.5" },
            analysis.removed.map(({ skillId, skill }) =>
              actionButton(
                {
                  class: "pill cursor-pointer border border-dashed border-slate-300 text-slate-500 hover:border-slate-400 hover:text-slate-800",
                  "aria-label": `Put ${skill} back`,
                },
                [icon("undo", "size-3.5"), skill],
                () => edit((overrides) => ({ ...overrides, removed: overrides.removed.filter((id) => id !== skillId) })),
              ),
            ),
          ),
        ]
      : []),
  );
  removed.hidden = analysis.removed.length === 0;

  continueButton.dataset.path = path;
  continueButton.replaceChildren(CONTINUE_LABELS[path], icon("arrow"));
}

/** @param {SkillGap} gap */
function gapRow(gap) {
  const transfer = gap.transfer
    ? el(
        "p",
        { class: "mt-2 flex items-start gap-2 text-xs text-slate-500" },
        el(
          "span",
          { class: "pill shrink-0 bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" },
          `−${Math.round(gap.transfer.credit * 100)}%`,
        ),
        el("span", {}, gap.transfer.reason),
      )
    : null;

  return el(
    "li",
    { class: "flex items-start gap-4 py-4" },
    el(
      "div",
      { class: "min-w-0 flex-1" },
      el(
        "div",
        { class: "flex flex-wrap items-center gap-2" },
        el("span", { class: "font-medium text-slate-900" }, gap.skill),
        gap.origin === "added" ? el("span", { class: "pill bg-violet-50 text-violet-700 ring-1 ring-violet-200" }, "Added by you") : null,
      ),
      el("div", { class: "mt-1.5" }, levelMeter(gap.currentLevel, gap.targetLevel)),
      transfer,
    ),
    el(
      "div",
      { class: "flex shrink-0 items-center gap-1" },
      el("span", { class: "pill bg-slate-100 text-slate-700" }, icon("clock", "size-3.5"), `${gap.estimatedHours} h`),
      actionButton({ class: "btn-ghost", "aria-label": `Remove ${gap.skill} from the gaps`, title: "Remove from the gaps" }, [icon("x")], () =>
        edit((overrides) => ({
          added: overrides.added.filter((added) => added.skillId !== gap.skillId),
          // A skill the developer added just goes away; one the goal asks for is remembered as removed.
          removed: gap.origin === "added" ? overrides.removed : [...overrides.removed, gap.skillId],
        })),
      ),
    ),
  );
}
