// Learning paths UI: plain ES module, no build step. Every piece of text from the
// API (including LLM output) goes into the DOM with textContent, never innerHTML.

const LEVELS = { 1: "aware", 2: "beginner", 3: "working", 4: "proficient", 5: "expert" };
const REASONS = {
  llm_disabled: "the LLM is switched off",
  no_credentials: "no valid API credentials",
  rate_limited: "the API rate limit was hit",
  overloaded: "the API was overloaded",
  timeout: "the LLM call timed out",
  network: "the API couldn't be reached",
  refusal: "the model declined",
  truncated: "the answer was cut off",
  invalid_output: "the answer wasn't usable",
  bad_request: "the request was rejected",
  unexpected: "an unexpected error",
};

const state = {
  skills: [],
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

function showError(error) {
  const box = $("#error");
  box.textContent = error ? `⚠ ${error.message}` : "";
  box.hidden = !error;
}

/** Runs an async UI action with the button disabled and errors shown. */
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
  if (!skill) throw new Error(`Pick a skill from the list ("${input.value}" isn't in the skill graph).`);
  return skill.id;
}

function fillLevelSelect(select, selected = 3) {
  select.replaceChildren(
    ...Object.entries(LEVELS).map(([value, label]) =>
      el("option", { value, selected: Number(value) === selected }, `${value} – ${label}`),
    ),
  );
}

// ---------- 1. Profile ----------

function renderChips(list, container, onRemove) {
  container.replaceChildren(
    ...list.map((item) =>
      el(
        "li",
        {},
        `${skillName(item.skillId)} · ${item.level} (${LEVELS[item.level]})`,
        el("button", { type: "button", "aria-label": `Remove ${skillName(item.skillId)}`, onclick: () => onRemove(item.skillId) }, "×"),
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
  const profiles = await api("GET", "/api/profiles");
  $("#profile-picker").replaceChildren(
    el("option", { value: "" }, "New profile…"),
    ...profiles.map((p) => el("option", { value: p.id, selected: p.id === selectedId }, `${p.name} → ${p.goal}`)),
  );
}

async function selectProfile(id) {
  history.replaceState(null, "", id ? `#${id}` : "#");
  state.profile = id ? await api("GET", `/api/profiles/${id}`) : null;
  fillForm(state.profile);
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
      ? await api("PATCH", `/api/profiles/${state.profile.id}`, body)
      : await api("POST", "/api/profiles", body);
    await refreshProfilePicker(saved.id);
    await selectProfile(saved.id);
  });
}

// ---------- 2. Gaps ----------

async function updateOverrides(change) {
  const current = state.profile.gapOverrides;
  const next = change(current);
  state.profile = await api("PATCH", `/api/profiles/${state.profile.id}`, { gapOverrides: next });
  await Promise.all([renderGaps(), loadPath()]);
}

async function renderGaps() {
  const analysis = await api("GET", `/api/profiles/${state.profile.id}/gaps`);
  $("#gaps-summary").textContent =
    `Goal: ${analysis.goal.title}. ${analysis.gaps.length} skill(s) to learn, about ${analysis.totalHours} h in total.`;
  $("#gaps-body").replaceChildren(
    ...analysis.gaps.map((gap) =>
      el(
        "tr",
        {},
        el("td", {}, gap.skill, gap.origin === "added" ? el("span", { class: "muted" }, " (added by you)") : null),
        el("td", {}, `${gap.currentLevel || "–"} → ${gap.targetLevel} (${LEVELS[gap.targetLevel]})`),
        el("td", {}, `${gap.estimatedHours} h`),
        el("td", { class: "muted" }, gap.transfer ? `${gap.transfer.reason} (−${Math.round(gap.transfer.credit * 100)}%)` : "–"),
        el(
          "td",
          {},
          el(
            "button",
            {
              type: "button",
              onclick: (e) =>
                guarded(e.target, () =>
                  updateOverrides((o) => ({
                    added: o.added.filter((a) => a.skillId !== gap.skillId),
                    removed: gap.origin === "added" ? o.removed : [...o.removed, gap.skillId],
                  })),
                ),
            },
            "Remove",
          ),
        ),
      ),
    ),
  );
  $("#gaps-met").textContent = analysis.met.length
    ? `Already there: ${analysis.met.map((m) => `${m.skill} (${m.currentLevel}/${m.targetLevel})`).join(", ")}.`
    : "";
  const removed = $("#gaps-removed");
  removed.replaceChildren();
  if (analysis.removed.length) {
    removed.append(
      "Removed by you: ",
      ...analysis.removed.map((r) =>
        el(
          "button",
          {
            type: "button",
            title: "Put it back",
            onclick: (e) =>
              guarded(e.target, () => updateOverrides((o) => ({ ...o, removed: o.removed.filter((id) => id !== r.skillId) }))),
          },
          `↺ ${r.skill}`,
        ),
      ),
    );
  }
}

async function addGap(event) {
  await guarded(event.target, async () => {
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
    renderPath(await api("GET", `/api/profiles/${state.profile.id}/path`));
  } catch (error) {
    if (error.status !== 404) throw error;
    renderPath(null);
  }
}

async function planPath(button) {
  await guarded(button, async () => {
    $("#planning").hidden = false;
    try {
      const result = await api("POST", `/api/profiles/${state.profile.id}/path`);
      renderPath({ ...result, stale: false });
      const banner = $("#change-banner");
      banner.textContent = result.change ? result.change.summary : "";
      banner.hidden = !result.change;
    } finally {
      $("#planning").hidden = true;
    }
  });
}

async function completeStep(button, stepId) {
  await guarded(button, async () => {
    const result = await api("POST", `/api/profiles/${state.profile.id}/path/steps/${stepId}/complete`);
    state.profile = await api("GET", `/api/profiles/${state.profile.id}`);
    fillForm(state.profile);
    renderPath(result);
    await renderGaps();
  });
}

function personalizationBadge(personalization) {
  if (personalization.source === "llm") {
    return el("span", { class: "badge llm" }, `Personalized by ${personalization.model}`);
  }
  const why = REASONS[personalization.reason] ?? personalization.reason;
  return el("span", { class: "badge fallback" }, `Rule-based guidance: ${why}`);
}

function renderGuidance(guidance) {
  if (!guidance) return null;
  return el(
    "div",
    { class: "step-body" },
    el("p", {}, guidance.summary),
    guidance.bridge ? el("p", {}, el("strong", {}, "From what you know: "), guidance.bridge) : null,
    guidance.exercises.length
      ? [el("strong", {}, "Practice"), el("ul", {}, guidance.exercises.map((x) => el("li", {}, x)))]
      : null,
    guidance.skip.length ? el("p", { class: "muted" }, `You can skim: ${guidance.skip.join("; ")}`) : null,
    el("p", { class: "source" }, guidance.source === "llm" ? "Written by the coach (Claude)" : "Written by the rule-based coach"),
  );
}

function renderPath(view) {
  $("#plan-path").textContent = view ? "Re-plan" : "Plan my path";
  $("#stale-banner").hidden = !view?.stale;
  $("#progress").hidden = !view;
  if (!view) {
    $("#path-meta").replaceChildren(el("p", { class: "muted" }, "No path yet. Plan one from the gaps above."));
    $("#steps").replaceChildren();
    return;
  }
  const { path, progress } = view;
  $("#path-meta").replaceChildren(
    el(
      "p",
      {},
      `v${path.version} · ${path.goal.title} · ${path.steps.length} steps · ${path.totalHours} h · about ${path.estimatedWeeks} week(s) at ${path.hoursPerWeek} h/week `,
      personalizationBadge(path.personalization),
    ),
  );
  $("#progress-bar").value = progress.percent;
  $("#progress-summary").textContent = progress.summary;

  const statusById = new Map(progress.steps.map((s) => [s.stepId, s]));
  $("#steps").replaceChildren(
    ...path.steps.map((step) => {
      const status = statusById.get(step.id);
      const canComplete = status.status === "next" || status.status === "available";
      return el(
        "li",
        { class: status.status },
        el(
          "div",
          { class: "step-head" },
          el("h3", {}, `${step.skill}: level ${step.fromLevel || 0} → ${step.targetLevel} (${LEVELS[step.targetLevel]})`),
          el("span", { class: "status" }, status.status === "blocked" ? `waiting for ${status.waitingFor.join(", ")}` : status.status),
        ),
        el("p", { class: "muted" }, `About ${step.estimatedHours} h`),
        renderGuidance(step.guidance),
        canComplete
          ? el("button", { type: "button", onclick: (e) => completeStep(e.target, step.id) }, "Mark as done")
          : null,
        status.completedAt ? el("p", { class: "muted" }, `Done on ${new Date(status.completedAt).toLocaleDateString()}`) : null,
      );
    }),
  );
}

// ---------- Start ----------

async function init() {
  const [skills, roles] = await Promise.all([api("GET", "/api/skills"), api("GET", "/api/roles")]);
  state.skills = skills;
  state.skillById = new Map(skills.map((s) => [s.id, s]));
  state.skillByName = new Map(skills.map((s) => [s.name.toLowerCase(), s]));
  $("#skill-options").replaceChildren(...skills.map((s) => el("option", { value: s.name })));
  $("#role-select").replaceChildren(...roles.map((r) => el("option", { value: r.id }, r.title)));
  for (const select of ["#skill-level", "#project-skill-level", "#gap-add-level"]) fillLevelSelect($(select));

  $("#profile-form").addEventListener("submit", saveProfile);
  $("#profile-picker").addEventListener("change", (e) => guarded(null, () => selectProfile(e.target.value)));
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
  $("#plan-path").addEventListener("click", (e) => planPath(e.target));
  $("#replan").addEventListener("click", (e) => planPath(e.target));

  const fromHash = location.hash.slice(1);
  await refreshProfilePicker(fromHash);
  await selectProfile(fromHash || null);
}

guarded(null, init);
