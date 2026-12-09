// Learning paths UI: plain ES module, no framework. Styling is Tailwind utility classes
// (built from src/ui/styles.css). Every piece of text from the API, including LLM output,
// goes into the DOM with textContent, never innerHTML.

const LEVELS = { 1: "aware", 2: "beginner", 3: "working", 4: "proficient", 5: "expert" };
const REASONS = {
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
};

const ICONS = {
  check: "M5 13l4 4L19 7",
  lock: "M8 11V8a4 4 0 118 0v3M6 11h12v9H6z",
  x: "M6 6l12 12M18 6L6 18",
  sparkle: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  clock: "M12 7v5l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z",
  undo: "M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3",
  chevron: "M9 5l7 7-7 7",
  warning: "M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
  bridge: "M4 17h16M6 17V9m12 8V9M4 9c3-4 13-4 16 0",
  spinner: "M12 3a9 9 0 109 9",
  trophy: "M8 21h8M12 17v4M7 4h10v5a5 5 0 01-10 0zM7 6H4v1a3 3 0 003 3M17 6h3v1a3 3 0 01-3 3",
  arrow: "M5 12h14m-6-6l6 6-6 6",
};

const state = {
  skillById: new Map(),
  skillByName: new Map(),
  profile: null,
  known: [], // [{ skillId, level }]
  projectSkills: [],
};

const $ = (selector) => document.querySelector(selector);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (value !== undefined && value !== null && value !== false) node.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function icon(name, className = "size-4") {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", className);
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICONS[name]);
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  return svg;
}

async function api(method, url, body) {
  const response = await fetch(url, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    const error = new Error(data?.message ?? `Request failed (${response.status})`);
    error.status = response.status;
    throw error;
  }
  return data;
}

let errorTimer;
function showError(error) {
  const toast = $("#error");
  clearTimeout(errorTimer);
  toast.textContent = error ? error.message : "";
  toast.hidden = !error;
  if (error) errorTimer = setTimeout(() => (toast.hidden = true), 6000);
}

/** Runs an async UI action with the button disabled and errors shown as a toast. */
async function guarded(button, action) {
  showError(null);
  if (button) button.disabled = true;
  try {
    await action();
  } catch (error) {
    showError(error);
  } finally {
    if (button) button.disabled = false;
  }
}

function skillName(id) {
  return state.skillById.get(id)?.name ?? `#${id}`;
}

function skillIdFromInput(input) {
  const skill = state.skillByName.get(input.value.trim().toLowerCase());
  if (!skill) throw new Error(`Pick a skill from the list: "${input.value}" isn't in the skill graph.`);
  return skill.id;
}

function fillLevelSelect(select, selected = 3) {
  select.replaceChildren(
    ...Object.entries(LEVELS).map(([value, label]) =>
      el("option", { value, selected: Number(value) === selected }, `${value} · ${label}`),
    ),
  );
}

/** Five segments: grey up to the current level, indigo for the levels still to climb. */
function levelMeter(current, target) {
  const segments = [1, 2, 3, 4, 5].map((level) => {
    let tone = "bg-slate-200";
    if (level <= current) tone = "bg-slate-400";
    else if (level <= target) tone = "bg-indigo-500";
    return el("span", { class: `h-1.5 w-4 rounded-full ${tone}` });
  });
  return el("span", { class: "flex items-center gap-0.5", title: `Level ${current || 0} → ${target}` }, segments);
}

// ---------- 1. Profile ----------

function renderChips(list, container, onRemove) {
  container.replaceChildren(
    ...list.map((item) =>
      el(
        "li",
        { class: "chip" },
        skillName(item.skillId),
        el("span", { class: "text-slate-400" }, `L${item.level}`),
        el(
          "button",
          {
            type: "button",
            class: "grid size-5 place-items-center rounded-full text-slate-400 hover:bg-slate-200 hover:text-slate-700",
            "aria-label": `Remove ${skillName(item.skillId)}`,
            onclick: () => onRemove(item.skillId),
          },
          icon("x", "size-3"),
        ),
      ),
    ),
  );
}

function renderKnownSkills() {
  renderChips(state.known, $("#skill-list"), (id) => {
    state.known = state.known.filter((s) => s.skillId !== id);
    renderKnownSkills();
  });
}

function renderProjectSkills() {
  renderChips(state.projectSkills, $("#project-skill-list"), (id) => {
    state.projectSkills = state.projectSkills.filter((s) => s.skillId !== id);
    renderProjectSkills();
  });
}

function upsert(list, skillId, level) {
  return [...list.filter((s) => s.skillId !== skillId), { skillId, level }];
}

function goalKind() {
  return document.querySelector('input[name="goalKind"]:checked').value;
}

function showGoalFields() {
  const kind = goalKind();
  for (const block of document.querySelectorAll("[data-goal]")) block.hidden = block.dataset.goal !== kind;
}

function goalFromForm() {
  switch (goalKind()) {
    case "role":
      return { kind: "role", roleId: $("#role-select").value };
    case "stack":
      return { kind: "stack", skillId: skillIdFromInput($("#stack-input")) };
    case "project":
      if (state.projectSkills.length === 0) throw new Error("Add at least one skill the project needs.");
      return {
        kind: "project",
        title: $("#project-title").value.trim(),
        description: $("#project-description").value.trim(),
        targets: state.projectSkills,
      };
  }
}

function fillForm(profile) {
  const form = $("#profile-form");
  form.name.value = profile?.name ?? "";
  form.yearsExperience.value = profile?.yearsExperience ?? 5;
  form.hoursPerWeek.value = profile?.hoursPerWeek ?? 5;
  state.known = profile ? profile.skills.map((s) => ({ ...s })) : [];
  state.projectSkills = [];
  renderKnownSkills();

  const input = profile?.goal.input ?? { kind: "role", roleId: $("#role-select").value };
  document.querySelector(`input[name="goalKind"][value="${input.kind}"]`).checked = true;
  if (input.kind === "role") $("#role-select").value = input.roleId;
  if (input.kind === "stack") $("#stack-input").value = skillName(input.skillId);
  if (input.kind === "project") {
    $("#project-title").value = input.title;
    $("#project-description").value = input.description ?? "";
    state.projectSkills = input.targets.map((t) => ({ ...t }));
  }
  renderProjectSkills();
  showGoalFields();
  $("#save-profile").textContent = profile ? "Save changes" : "Create profile";
}

async function refreshProfilePicker(selectedId) {
  const profiles = await api("GET", "/api/v1/profiles");
  $("#profile-picker").replaceChildren(
    el("option", { value: "" }, "New profile…"),
    ...profiles.map((p) => el("option", { value: p.id, selected: p.id === selectedId }, `${p.name} → ${p.goal}`)),
  );
}

async function selectProfile(id) {
  history.replaceState(null, "", id ? `#${id}` : location.pathname);
  state.profile = id ? await api("GET", `/api/v1/profiles/${id}`) : null;
  $("#profile-picker").value = id ?? "";
  fillForm(state.profile);
  $("#welcome").hidden = Boolean(state.profile);
  $("#gaps-section").hidden = !state.profile;
  $("#path-section").hidden = !state.profile;
  $("#change-banner").hidden = true;
  if (state.profile) await Promise.all([renderGaps(), loadPath()]);
}

async function saveProfile(event) {
  event.preventDefault();
  const form = event.target;
  await guarded($("#save-profile"), async () => {
    const body = {
      name: form.name.value.trim(),
      yearsExperience: Number(form.yearsExperience.value),
      hoursPerWeek: Number(form.hoursPerWeek.value),
      skills: state.known,
      goal: goalFromForm(),
    };
    const saved = state.profile
      ? await api("PATCH", `/api/v1/profiles/${state.profile.id}`, body)
      : await api("POST", "/api/v1/profiles", body);
    await refreshProfilePicker(saved.id);
    await selectProfile(saved.id);
  });
}

// ---------- 2. Gaps ----------

async function updateOverrides(change) {
  const next = change(state.profile.gapOverrides);
  state.profile = await api("PATCH", `/api/v1/profiles/${state.profile.id}`, { gapOverrides: next });
  await Promise.all([renderGaps(), loadPath()]);
}

function gapRow(gap) {
  return el(
    "li",
    { class: "flex items-start gap-4 py-3.5" },
    el(
      "div",
      { class: "min-w-0 flex-1" },
      el(
        "div",
        { class: "flex flex-wrap items-center gap-2" },
        el("span", { class: "font-medium text-slate-900" }, gap.skill),
        gap.origin === "added"
          ? el("span", { class: "pill bg-violet-50 text-violet-700 ring-1 ring-violet-200" }, "Added by you")
          : null,
      ),
      el(
        "div",
        { class: "mt-1.5 flex items-center gap-3 text-xs text-slate-500" },
        levelMeter(gap.currentLevel, gap.targetLevel),
        `L${gap.currentLevel || 0} → L${gap.targetLevel} · ${LEVELS[gap.targetLevel]}`,
      ),
      gap.transfer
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
        : null,
    ),
    el(
      "div",
      { class: "flex shrink-0 items-center gap-1" },
      el("span", { class: "pill bg-slate-100 text-slate-700" }, icon("clock", "size-3.5"), `${gap.estimatedHours} h`),
      el(
        "button",
        {
          type: "button",
          class: "btn-ghost",
          "aria-label": `Remove ${gap.skill} from the gaps`,
          title: "Remove from the gaps",
          onclick: (e) =>
            guarded(e.currentTarget, () =>
              updateOverrides((o) => ({
                added: o.added.filter((a) => a.skillId !== gap.skillId),
                removed: gap.origin === "added" ? o.removed : [...o.removed, gap.skillId],
              })),
            ),
        },
        icon("x"),
      ),
    ),
  );
}

async function renderGaps() {
  const analysis = await api("GET", `/api/v1/profiles/${state.profile.id}/gaps`);
  $("#gaps-summary").textContent =
    `${analysis.goal.title} · ${analysis.gaps.length} skill(s) to learn · about ${analysis.totalHours} h`;
  $("#gaps-list").replaceChildren(
    ...(analysis.gaps.length
      ? analysis.gaps.map(gapRow)
      : [el("li", { class: "py-6 text-center text-sm text-slate-500" }, "No gaps: you already meet every target for this goal.")]),
  );

  $("#gaps-met").replaceChildren(
    ...(analysis.met.length
      ? [
          el("p", { class: "field-label" }, "Already there"),
          el(
            "div",
            { class: "flex flex-wrap gap-1.5" },
            analysis.met.map((m) =>
              el(
                "span",
                { class: "pill bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" },
                icon("check", "size-3.5"),
                `${m.skill} L${m.currentLevel}`,
              ),
            ),
          ),
        ]
      : []),
  );

  $("#gaps-removed").replaceChildren(
    ...(analysis.removed.length
      ? [
          el("p", { class: "field-label" }, "Removed by you"),
          el(
            "div",
            { class: "flex flex-wrap gap-1.5" },
            analysis.removed.map((r) =>
              el(
                "button",
                {
                  type: "button",
                  title: "Put it back",
                  class: "pill border border-dashed border-slate-300 text-slate-500 hover:border-slate-400 hover:text-slate-800",
                  onclick: (e) =>
                    guarded(e.currentTarget, () =>
                      updateOverrides((o) => ({ ...o, removed: o.removed.filter((id) => id !== r.skillId) })),
                    ),
                },
                icon("undo", "size-3.5"),
                r.skill,
              ),
            ),
          ),
        ]
      : []),
  );
}

async function addGap(event) {
  await guarded(event.currentTarget, async () => {
    const skillId = skillIdFromInput($("#gap-add-input"));
    const level = Number($("#gap-add-level").value);
    await updateOverrides((o) => ({
      added: upsert(o.added, skillId, level),
      removed: o.removed.filter((id) => id !== skillId),
    }));
    $("#gap-add-input").value = "";
  });
}

// ---------- 3. Path and progress ----------

async function loadPath() {
  try {
    renderPath(await api("GET", `/api/v1/profiles/${state.profile.id}/path`));
  } catch (error) {
    if (error.status !== 404) throw error;
    renderPath(null);
  }
}

async function planPath(button) {
  const label = button.textContent;
  button.replaceChildren(icon("spinner", "size-4 animate-spin"), "Asking the coach…");
  await guarded(button, async () => {
    try {
      const result = await api("POST", `/api/v1/profiles/${state.profile.id}/path`);
      renderPath({ ...result, stale: false });
      const banner = $("#change-banner");
      banner.textContent = result.change ? result.change.summary : "";
      banner.hidden = !result.change;
    } finally {
      button.textContent = label;
    }
  });
}

async function completeStep(button, stepId) {
  await guarded(button, async () => {
    const result = await api("POST", `/api/v1/profiles/${state.profile.id}/path/steps/${stepId}/complete`);
    state.profile = await api("GET", `/api/v1/profiles/${state.profile.id}`);
    fillForm(state.profile);
    renderPath(result);
    await renderGaps();
  });
}

function personalizationBadge(personalization) {
  if (personalization.source === "llm") {
    return el(
      "span",
      { class: "pill bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" },
      icon("sparkle", "size-3.5"),
      `Personalized by ${personalization.model}`,
    );
  }
  return el(
    "span",
    { class: "pill bg-amber-50 text-amber-800 ring-1 ring-amber-200", title: "The rule-based coach wrote this guidance" },
    icon("warning", "size-3.5"),
    `Rule-based guidance · ${REASONS[personalization.reason] ?? personalization.reason}`,
  );
}

function statTile(label, value, unit) {
  return el(
    "div",
    { class: "rounded-xl bg-slate-50 p-4 ring-1 ring-slate-200/60" },
    el("p", { class: "text-xs font-medium text-slate-500" }, label),
    el("p", { class: "mt-1 text-2xl font-semibold tracking-tight text-slate-900" }, String(value), el("span", { class: "ml-1 text-sm font-medium text-slate-400" }, unit)),
  );
}

const MARKER = {
  done: "bg-emerald-500 text-white ring-4 ring-emerald-50",
  next: "bg-indigo-600 text-white ring-4 ring-indigo-100",
  available: "bg-white text-slate-600 ring-1 ring-slate-300",
  blocked: "bg-slate-100 text-slate-400 ring-1 ring-slate-200",
};
const CARD = {
  done: "bg-slate-50/70 ring-1 ring-slate-200",
  next: "bg-white ring-2 ring-indigo-500 shadow-md shadow-indigo-100",
  available: "bg-white ring-1 ring-slate-200",
  blocked: "bg-white ring-1 ring-slate-200",
};

function statusPill(status) {
  switch (status.status) {
    case "done":
      return el("span", { class: "pill bg-emerald-50 text-emerald-700" }, icon("check", "size-3.5"), "Done");
    case "next":
      return el("span", { class: "pill bg-indigo-50 text-indigo-700" }, "Up next");
    case "available":
      return el("span", { class: "pill bg-slate-100 text-slate-600" }, "Ready");
    default:
      return el("span", { class: "pill bg-amber-50 text-amber-800" }, icon("lock", "size-3.5"), `Waiting for ${status.waitingFor.join(", ")}`);
  }
}

function renderGuidance(guidance, open) {
  if (!guidance) return null;
  const fromLlm = guidance.source === "llm";
  return el(
    "details",
    { class: "group mt-3", open },
    el(
      "summary",
      { class: "flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-slate-700 select-none [&::-webkit-details-marker]:hidden" },
      icon("chevron", "size-4 text-slate-400 transition-transform group-open:rotate-90"),
      "Coach's advice",
      el(
        "span",
        { class: fromLlm ? "pill bg-emerald-50 text-emerald-700" : "pill bg-slate-100 text-slate-500" },
        fromLlm ? icon("sparkle", "size-3") : null,
        fromLlm ? "Claude" : "Rules",
      ),
    ),
    el(
      "div",
      { class: "mt-3 space-y-3 border-l-2 border-slate-100 pl-4 text-sm" },
      el("p", { class: "text-slate-700" }, guidance.summary),
      guidance.bridge
        ? el(
            "div",
            { class: "flex gap-2.5 rounded-lg bg-indigo-50/70 p-3 text-indigo-950" },
            icon("bridge", "mt-0.5 size-4 shrink-0 text-indigo-500"),
            el("p", {}, el("span", { class: "font-semibold" }, "From what you know: "), guidance.bridge),
          )
        : null,
      guidance.exercises.length
        ? el(
            "div",
            {},
            el("p", { class: "mb-1.5 text-xs font-semibold tracking-wide text-slate-500 uppercase" }, "Practice"),
            el(
              "ul",
              { class: "space-y-1.5" },
              guidance.exercises.map((exercise) =>
                el("li", { class: "flex gap-2 text-slate-700" }, el("span", { class: "mt-1.5 size-1.5 shrink-0 rounded-full bg-indigo-400" }), exercise),
              ),
            ),
          )
        : null,
      guidance.skip.length
        ? el(
            "div",
            { class: "flex flex-wrap items-center gap-1.5" },
            el("span", { class: "text-xs font-semibold tracking-wide text-slate-500 uppercase" }, "Skim"),
            guidance.skip.map((topic) => el("span", { class: "pill bg-amber-50 text-amber-800 ring-1 ring-amber-200" }, topic)),
          )
        : null,
    ),
  );
}

function stepItem(step, status, index) {
  const marker =
    status.status === "done" ? icon("check", "size-4") : status.status === "blocked" ? icon("lock", "size-4") : String(index + 1);
  const canComplete = status.status === "next" || status.status === "available";
  return el(
    "li",
    {
      class:
        "relative pl-14 after:absolute after:top-12 after:-bottom-4 after:left-5 after:w-px after:bg-slate-200 last:after:hidden",
    },
    el("span", { class: `absolute top-3 left-0 grid size-10 place-items-center rounded-full text-sm font-semibold ${MARKER[status.status]}` }, marker),
    el(
      "div",
      { class: `rounded-xl p-4 transition ${CARD[status.status]}` },
      el(
        "div",
        { class: "flex flex-wrap items-start justify-between gap-2" },
        el(
          "div",
          {},
          el("h3", { class: status.status === "done" ? "font-semibold text-slate-500 line-through decoration-slate-300" : "font-semibold text-slate-900" }, step.skill),
          el(
            "div",
            { class: "mt-1 flex items-center gap-3 text-xs text-slate-500" },
            levelMeter(step.fromLevel, step.targetLevel),
            `L${step.fromLevel || 0} → L${step.targetLevel} · ${LEVELS[step.targetLevel]}`,
          ),
        ),
        el(
          "div",
          { class: "flex items-center gap-1.5" },
          statusPill(status),
          el("span", { class: "pill bg-slate-100 text-slate-700" }, icon("clock", "size-3.5"), `${step.estimatedHours} h`),
        ),
      ),
      renderGuidance(step.guidance, status.status === "next"),
      canComplete || status.completedAt
        ? el(
            "div",
            { class: "mt-4 flex items-center justify-end" },
            canComplete
              ? el(
                  "button",
                  { type: "button", class: status.status === "next" ? "btn-primary" : "btn-secondary", onclick: (e) => completeStep(e.currentTarget, step.id) },
                  icon("check"),
                  "Mark as done",
                )
              : el("span", { class: "text-xs font-medium text-emerald-700" }, `Completed ${new Date(status.completedAt).toLocaleDateString()}`),
          )
        : null,
    ),
  );
}

function renderPath(view) {
  $("#plan-path").textContent = view ? "Re-plan" : "Plan my path";
  $("#stale-banner").hidden = !view?.stale;
  $("#progress").hidden = !view;
  $("#stats").hidden = !view;
  $("#path-empty").hidden = Boolean(view);
  if (!view) {
    $("#done-banner").hidden = true;
    $("#path-meta").replaceChildren();
    $("#steps").replaceChildren();
    return;
  }
  const { path, progress } = view;
  $("#path-meta").replaceChildren(
    el("span", {}, `v${path.version} · ${path.goal.title}`),
    personalizationBadge(path.personalization),
  );
  $("#stats").replaceChildren(
    statTile("Steps done", `${progress.doneSteps}/${progress.totalSteps}`, ""),
    statTile("Hours left", progress.remainingHours, "h"),
    statTile("Weeks left", progress.remainingWeeks, `at ${path.hoursPerWeek} h/wk`),
    statTile("Progress", progress.percent, "%"),
  );
  $("#progress-bar").style.width = `${progress.percent}%`;
  $("#progress-summary").textContent = progress.summary;
  renderDone(view);
  // Once the goal is reached, re-planning the same goal has nothing to add, so it steps back.
  $("#plan-path").className = progress.percent === 100 && !view.stale ? "btn-secondary" : "btn-primary";

  const statusById = new Map(progress.steps.map((s) => [s.stepId, s]));
  $("#steps").replaceChildren(...path.steps.map((step, index) => stepItem(step, statusById.get(step.id), index)));
}

function renderDone(view) {
  const { path, progress } = view;
  const banner = $("#done-banner");
  banner.hidden = progress.percent !== 100 || view.stale;
  if (banner.hidden) return;

  const learnedHours = path.steps.reduce((sum, step) => sum + step.estimatedHours, 0);
  const headline = path.steps.length > 0 ? `Goal reached: ${path.goal.title}` : `You already meet ${path.goal.title}`;
  const detail =
    path.steps.length > 0
      ? `You finished all ${path.steps.length} steps, about ${learnedHours} h of learning. These skills are now on your profile at the target level:`
      : "Every target for this goal is already at the level it needs, so there's nothing to learn here.";

  banner.replaceChildren(
    el(
      "div",
      { class: "flex flex-col gap-4 rounded-[15px] bg-white/95 p-5 sm:flex-row sm:items-start" },
      el("span", { class: "grid size-12 shrink-0 place-items-center rounded-2xl bg-emerald-500 text-white shadow-md shadow-emerald-200" }, icon("trophy", "size-6")),
      el(
        "div",
        { class: "min-w-0 flex-1" },
        el("p", { class: "text-base font-semibold text-slate-900" }, headline),
        el("p", { class: "mt-1 text-sm text-slate-600" }, detail),
        path.steps.length > 0
          ? el(
              "ul",
              { class: "mt-3 flex flex-wrap gap-1.5" },
              path.steps.map((step) =>
                el("li", { class: "pill bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" }, icon("check", "size-3.5"), `${step.skill} L${step.targetLevel}`),
              ),
            )
          : null,
        el(
          "div",
          { class: "mt-4 flex flex-wrap items-center gap-3" },
          el("button", { type: "button", class: "btn-primary", onclick: pickNextGoal }, "Pick your next goal", icon("arrow")),
          el("span", { class: "text-xs text-slate-500" }, "Change the goal, save, then re-plan. Your finished work carries over."),
        ),
      ),
    ),
  );
}

function pickNextGoal() {
  const field = $("#goal-field");
  field.scrollIntoView({ behavior: "smooth", block: "center" });
  field.classList.add("ring-4", "ring-indigo-200");
  setTimeout(() => field.classList.remove("ring-4", "ring-indigo-200"), 1800);
  const kind = goalKind();
  const target = kind === "role" ? $("#role-select") : kind === "stack" ? $("#stack-input") : $("#project-title");
  target.focus({ preventScroll: true });
}

// ---------- Start ----------

async function init() {
  const [skills, roles] = await Promise.all([api("GET", "/api/v1/skills"), api("GET", "/api/v1/roles")]);
  state.skillById = new Map(skills.map((s) => [s.id, s]));
  state.skillByName = new Map(skills.map((s) => [s.name.toLowerCase(), s]));
  $("#skill-options").replaceChildren(...skills.map((s) => el("option", { value: s.name })));
  $("#role-select").replaceChildren(...roles.map((r) => el("option", { value: r.id }, r.title)));
  for (const select of ["#skill-level", "#project-skill-level", "#gap-add-level"]) fillLevelSelect($(select));

  $("#profile-form").addEventListener("submit", saveProfile);
  $("#profile-picker").addEventListener("change", (e) => guarded(null, () => selectProfile(e.target.value || null)));
  $("#new-profile").addEventListener("click", () => guarded(null, () => selectProfile(null)));
  for (const radio of document.querySelectorAll('input[name="goalKind"]')) radio.addEventListener("change", showGoalFields);
  $("#add-skill").addEventListener("click", () =>
    guarded(null, async () => {
      state.known = upsert(state.known, skillIdFromInput($("#skill-input")), Number($("#skill-level").value));
      $("#skill-input").value = "";
      renderKnownSkills();
    }),
  );
  $("#add-project-skill").addEventListener("click", () =>
    guarded(null, async () => {
      state.projectSkills = upsert(state.projectSkills, skillIdFromInput($("#project-skill-input")), Number($("#project-skill-level").value));
      $("#project-skill-input").value = "";
      renderProjectSkills();
    }),
  );
  $("#gap-add").addEventListener("click", addGap);
  $("#plan-path").addEventListener("click", (e) => planPath(e.currentTarget));
  $("#replan").addEventListener("click", () => planPath($("#plan-path")));

  const fromHash = location.hash.slice(1);
  await refreshProfilePicker(fromHash);
  await selectProfile(fromHash || null);
}

guarded(null, init);
