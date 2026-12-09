# Work log

Decisions that shaped this solution, and why. Each decision has an ID, and every commit that carries it out ends with a `Decision: Dn` trailer. Check with `git log --grep="Decision: D3$" --oneline`. This is a late entry: the deadline was 9 Dec, 09:00 CET, and on 9 Dec the organizer extended mine in a private message to Mon 14 Dec 2026, 23:59 CET, on the terms that a late entry isn't eligible for prizes. "When" gives the real date instead of a hackathon day.

## About your build

| | |
|---|---|
| Stack you built in | TypeScript (Node.js 24) |
| Interface (API, CLI, UI, other) | JSON API (Fastify) and a single-page web UI served by the same process |
| Coding agent(s) and model(s) | Claude Code: Claude Opus 5.5 for the build; Claude Fable 5.2 for the review (D11) and most fixes, with Opus 5.5 again for the last UI changes |
| LLM used in the agent feature | Claude Opus 5.5 through `@anthropic-ai/sdk`, with a rule-based fallback |
| Extensions built, if any | Transfer credit from related skills, with what to skim; path versions that keep progress across re-plans; a three-step web UI with a searchable skill picker; a goal-reached state; profile deletion; versioned API (`/api/v1`) |

## Decisions

### D1. TypeScript on Node 24 with no build step: Fastify, Zod, node:sqlite, node:test

- **When:** 2026-12-09
- **Area:** architecture, tooling
- **Context:** my home stack is PHP and Laravel. My distance is "close", so I could pick TypeScript (Node.js) or Python. Judges score how idiomatic the code is in the chosen stack, so the toolchain should look like current Node practice, not PHP written in TypeScript.
- **Options considered:** Python with FastAPI; TypeScript compiled with `tsc` or `tsx`, Express and Prisma; TypeScript run directly by Node 24 (type stripping), Fastify with Zod schemas, built-in `node:sqlite` and `node:test`.
- **Choice:** TypeScript, run directly by Node 24, with Fastify 5 and `fastify-type-provider-zod`, `node:sqlite` and `node:test`.
- **Why:** TypeScript is the more useful second stack next to my Laravel and frontend work. Node 24 runs `.ts` files itself, so there is no build step or dist folder. One Zod schema validates requests and types the handlers. Using built-in SQLite and the built-in test runner keeps dependencies to five. Trade-off: type stripping forbids enums, namespaces and parameter properties, and imports need `.ts` extensions, which is less familiar. I accepted that because it's where Node is going.
- **Agent's role:** I chose the language. Claude Code checked which Node versions were installed (24 was available), looked up current package versions, proposed the runtime and libraries, and scaffolded the project with a health-check test.
- **Commits:** `cb6c3d8`, and any later ones: `git log --grep="Decision: D1$"`
- **Looking back:** Type stripping held up: no build step from the first commit to the last. The one cost was the UI, which stayed plain JavaScript outside `tsc` until D15 typed it with JSDoc.

### D2. Give the coding agent written rules and hard guardrails from the first commit

- **When:** 2026-12-09
- **Area:** agent setup
- **Context:** most of the code is written by Claude Code, and reviewers trace decisions through the git history. Rules the agent only hears once in chat get lost between sessions.
- **Options considered:** prompt each session by hand; a `CLAUDE.md` only; a `CLAUDE.md` plus `.claude/settings.json` permission rules.
- **Choice:** a `CLAUDE.md` with stack rules, layout, commands and working rules (work log, trailers, no secrets, LLM fallback), plus `.claude/settings.json` that **denies** force-push, rebase, amend, hard reset and reading `.env`, and pre-allows the check commands.
- **Why:** the deny rules block the usual forms of a history rewrite instead of only asking the agent not to, and keep secrets out of the agent's context. Pre-allowing `npm run check` lets the agent run it before every commit without asking. Trade-off: if I ever need to fix a commit, I do it by hand.
- **Agent's role:** Claude Code drafted both files from the challenge brief and the work log template. I keep them up to date as the rules change.
- **Commits:** `7e6e54e`, `14ca003`, and any later ones: `git log --grep="Decision: D2$"`
- **Looking back:** The deny rules match command prefixes, so a variant like `git push origin main --force` would probably get through (not tested). Nothing checked that `npm run check` ran or that a trailer named a real entry, so git hooks in `.githooks/` now do both. A commit with no trailer still passes, since not every commit carries out a decision.

### D3. Goals resolve to explicit target skills; prior knowledge lowers the price of a gap

- **When:** 2026-12-09
- **Area:** data, domain
- **Context:** a goal can be a role, a stack or a project, but gap analysis needs one shape. The skill graph only has parent links, so it can't say that Laravel experience helps with Express.js. The brief asks for gaps "starting from the skill graph", and the challenge page hints at "what to skip because you already know it".
- **Options considered:** ask the LLM for the gaps every time; keep a list of target skills per goal and subtract the known skills; the same subtraction plus a transfer model that lowers the cost of a gap when a related skill is known.
- **Choice:** every goal resolves to a list of `{skillId, level}` targets. Roles come from a small role catalog, a stack is the skill plus its ancestors and common companions, and a project lists its skills. Gaps are the targets minus known levels, priced in hours per level. A gap is cheaper when the developer knows an ancestor (JavaScript → TypeScript, up to 50%) or a member of the same concept family (Laravel → Express.js, MySQL → PostgreSQL), scaled by level. Each transfer carries a sentence saying what to skim.
- **Why:** the result is deterministic, so it's testable and the same with or without an LLM. The catalog is plain data keyed by skill name, and a test fails if a name drifts from `skills.json`. Trade-off: the families and hour figures are my judgment, not measured, and the catalog only covers common roles. Project goals and manual "add skill" fill the rest.
- **Agent's role:** Claude Code proposed the target-list model and the transfer rule and wrote the catalog and tests. It made the graph loader link parents in a second pass, because some parents (MS 365, Project Management) appear in `skills.json` after their children.
- **Commits:** `3a8b661`, and any later ones: `git log --grep="Decision: D3$"`
- **Looking back:** Stack goals target every ancestor, and the analysis only read the levels typed in, so a MySQL developer was sent to learn SQL from zero. D12 fixed it. The hour figures are still my estimates.

### D4. Order the path by prerequisites, keep the goal's priority, price it in hours and weeks

- **When:** 2026-12-09
- **Area:** domain
- **Context:** a learning path has to be workable step by step. You can't start Next.js before React.js and Node.js. It also has to say how long it takes.
- **Options considered:** sort by estimated hours (quick wins first); a plain topological sort; a topological sort that breaks ties by the goal's own order. For time: a single total, or hours per level converted to weeks with the developer's weekly hours.
- **Choice:** one step per missing skill. Its prerequisites are its ancestors in the graph plus a short hand-written list (Docker before Kubernetes, React before Next.js), counting only those that are also gaps. Steps are ordered so prerequisites come first, and among ready steps the goal's order wins. The time is the sum of the gap hours, divided by `hoursPerWeek` and rounded up to weeks. Each step gets one activity per level climbed.
- **Why:** the goal lists skills by importance, so ties should keep that order instead of quick wins first. One step per skill gives stable step ids (`skill-<id>`), so progress survives a re-plan (see D5). A cycle in the hand-written list can't hang the planner, which falls back to goal order. Trade-off: steps are whole skills, not finer topics. The coach (D6) adds the finer detail.
- **Agent's role:** Claude Code wrote the planner and the ordering tests, including "a prerequisite you already know is not a dependency".
- **Commits:** `7ce4779`, and any later ones: `git log --grep="Decision: D4$"`
- **Looking back:** The ordering held up. Steps are whole skills, so REST API is one 56 h block; splitting big steps into topics would make progress feel steadier.

### D5. Record progress per skill, not per step, and explain every re-plan

- **When:** 2026-12-09
- **Area:** data, domain
- **Context:** the brief asks the progress check to say "when a step is done, what comes next, and what happens if the path changes". If a goal or skill change rebuilds the path, progress stored against step rows would be lost or orphaned.
- **Options considered:** mark steps done inside the stored path; record completions per skill and level, and derive step status from them.
- **Choice:** a completion is `{skillId, level, completedAt}`. A step counts as done when a completion reaches its target level. Finishing a step also raises the skill in the profile, so the next re-plan treats it as known. Step status (done, next, available, blocked with "waiting for") is computed, never stored. A re-plan creates a new path version, and `diffPaths` reports added, dropped and retargeted steps and the finished work that carried over.
- **Why:** progress survives any re-plan with no migration code, and the developer is told what changed in plain words. The percentage is weighted by hours, not step count, so finishing a 2 h step doesn't look like a 40 h one. Trade-off: completion is self-reported. There's no quiz to prove it.
- **Agent's role:** Claude Code proposed keying progress by skill after the step ids from D4 made it possible, and wrote the goal-switch test that checks finished TypeScript work survives a move from full-stack to backend.
- **Commits:** `31b76b9`, `c359d0a`, `7f510a5`, and any later ones: `git log --grep="Decision: D5$"`
- **Looking back:** The completion and the profile could disagree: lowering a skill left its step done and the path stale for good (D13). The API also completed a step whose prerequisite wasn't done, which only the UI had prevented. And a re-plan dropped finished steps, so even "Ask the coach again" sent progress back to 0%; they now stay in the new version as done.

### D6. Agent feature: Claude tailors each step, and a rule-based coach covers every failure

- **When:** 2026-12-09
- **Area:** agent feature, error handling
- **Context:** the brief needs "an LLM doing real work", and judges score "how well your agent feature works, including when an LLM call fails". The plan (D3–D5) is already deterministic, so the LLM's job is the part rules do badly: explaining a new skill in terms of the developer's existing ones.
- **Options considered:** let the LLM build the whole path (hard to test, and it fails completely when the call fails); let it write per-step guidance for a fixed plan; a chat agent. For failures: return an error; retry until it works; fall back to deterministic guidance and say so.
- **Choice:** `ClaudeCoach` sends the planned steps and the developer's skills (no name) to Claude Opus 5.5 with a Zod structured-output schema. Each step comes back with a summary, a "bridge" from known skills (Laravel middleware → Express middleware), exercises and topics to skip. `FallbackCoach` wraps it, and any failure becomes rule-based guidance plus a reason: `no_credentials`, `rate_limited`, `overloaded`, `timeout`, `network`, `refusal`, `truncated`, `invalid_output`, `bad_request` or `llm_disabled`. The path records `source: llm | fallback` and each step's guidance records `llm | rules`. Output is trimmed to limits, and steps Claude skipped are filled by rules. Server-side `fallbacks: "default"` lets the API retry a refusal on another model. The timeout is 45 s with 1 SDK retry, and effort is `low` to keep the wait reasonable in a UI.
- **Why:** a failed LLM call costs some personalization, never the path itself, and the user can see which happened. Trade-offs: a request waits for Claude, up to the timeout, before falling back. Fallback guidance is generic.
- **Agent's role:** Claude Code first used `messages.parse`. The failure tests it wrote showed refusals, truncation and bad JSON all coming back as `unexpected`, because `parse` throws one generic error before `stop_reason` can be checked. It switched to `create` plus the same Zod format's `parse`, and all 12 failure cases now report the right reason. The tests run a real SDK client against a fake `fetch`, so the SDK's own error classes are covered and no test calls the API.
- **Commits:** `1f149e6`, `760d2c9`, `06fc4d9`, `7f510a5`, and any later ones: `git log --grep="Decision: D6$"`
- **Looking back:** the review (D11) measured the fallback. With one SDK retry it arrived after twice the timeout, or after a 429's `retry-after` wait: about 90 s in the worst case, not 45. The coach now makes one attempt and owns its timeout and retry settings, so the tests cover them. An answer that matched the schema with empty summaries used to count as success. An entry with no summary or no exercises is now filled by rules, and an answer with nothing usable falls back as `invalid_output`. Missing credentials are recognized by the SDK's `CredentialsError` class instead of the error text.

### D7. Thin Fastify routes over a service layer; SQLite holds documents plus completion rows

- **When:** 2026-12-09
- **Area:** architecture, data, interface
- **Context:** the domain (D3–D5) and coach (D6) are pure and tested. They need persistence and an HTTP interface the UI and judges can use, without turning the domain into framework code.
- **Options considered:** for storage, an ORM with migrations (Prisma or Drizzle), raw SQL tables for every entity, or `node:sqlite` with profiles and paths stored as JSON documents and completions as rows. For HTTP, logic inside route handlers, or a `LearningService` with one method per use case and routes that only validate and delegate.
- **Choice:** `node:sqlite` with three tables. Profiles and path versions are JSON documents, because they're always read and written whole. Completions are rows keyed by profile and skill, keeping the highest level. A `LearningService` holds the use cases. Completing a step writes the completion and raises the profile's skill in one transaction. Routes validate params and bodies with Zod and map domain errors to status codes: 400 for invalid input, 404 for missing records, 422 for an unknown skill or a step outside the path. `GET /progress` also says whether the path is stale, meaning the profile changed since it was planned.
- **Why:** no ORM and no migration tool for three tables. The documents match how the data is used. Staleness compares only the steps still to do with a fresh plan, so finishing a step doesn't flag the path as stale. Trade-off: no response schemas yet, so responses aren't filtered by Zod. Tests run the whole flow through `app.inject()` with an in-memory database.
- **Agent's role:** Claude Code wrote the store, service and routes and an end-to-end test: create profile → edit gaps → plan → complete a step → change goal → re-plan. It then smoke-tested the real server with the LLM off.
- **Commits:** `c5282e0`, `8b896dd`, `d5409bc`, and any later ones: `git log --grep="Decision: D7$"`
- **Looking back:** I skipped response schemas, against my own `CLAUDE.md`, and D14 added them. Errors Fastify raises itself, such as malformed JSON, came back as 500 until the review.

### D8. A no-build web UI served by the same Fastify process

- **When:** 2026-12-09
- **Area:** interface
- **Context:** any interface is allowed, but the demo and reviewers need to see all five capabilities quickly. The judged stack is the TypeScript service, not a frontend framework.
- **Options considered:** API only, with curl in the demo; a React or Vite frontend (a second build and toolchain); one static page with plain ES modules served by `@fastify/static`.
- **Choice:** one page in three sections. Profile has skills with levels and a goal that is a role, a stack or a project. Gaps lets you remove a gap, put it back or add a skill. Path shows the steps with status, guidance and "Mark as done", plus a progress bar, a stale-path banner with Re-plan, and a change summary after a re-plan. A badge shows whether Claude or the rule-based coach wrote the guidance, and why.
- **Why:** there's nothing to build or install for the UI, and it shows the API as it is. All API text, including LLM output, goes into the DOM with `textContent`, never `innerHTML`, so model output or a profile name can't inject markup. Trade-off: plain DOM code is more verbose than a component framework.
- **Agent's role:** Claude Code wrote the page and tested it in Chrome against a local server with the LLM off: create, plan, mark a step done, change the goal, re-plan. That walk-through found the "finished step shown as dropped" bug fixed under D5.
- **Commits:** `675943c`, `d20a323`, `5708954`, and any later ones: `git log --grep="Decision: D8$"`
- **Looking back:** With all three sections on one page, I could change the goal while the old goal's plan stayed on screen. D15 turned it into steps.

### D9. Restyle the UI with Tailwind CSS 4, built by its CLI

- **When:** 2026-12-09
- **Area:** interface, tooling
- **Context:** I reviewed the first UI (D8) in the browser and asked for a more modern look, "Tailwind style or something".
- **Options considered:** hand-written CSS in a Tailwind-like style; the Tailwind Play CDN script (no build, but a runtime network call and not meant for production); Tailwind 4 through `@tailwindcss/cli` as a dev dependency, generating `public/styles.css`.
- **Choice:** Tailwind 4 with the CLI. `src/ui/styles.css` holds the entry, the theme and a few shared `@utility` blocks (`card`, `btn-primary`, `pill`, ...). `predev` and `prestart` build it, and the output is git-ignored. The new layout has a sticky profile column, gaps with level meters and "−32%" transfer pills, stat tiles, a step timeline with done, next, ready and blocked markers, and collapsible coach advice, open for the next step.
- **Why:** it's the standard Tailwind setup, with no CDN script, no runtime network call and no framework. A fresh checkout still runs with `npm install && npm run dev`. Trade-off: one more build step, which runs automatically. npm held back `@parcel/watcher`'s optional native rebuild script. It's only a fallback, and the prebuilt binary works, so I left it unapproved.
- **Agent's role:** Claude Code proposed the CLI setup over the CDN, converted the shared classes to `@utility` (Tailwind 4 only `@apply`s utilities), rewrote the rendering, and checked plan → mark done → timeline update in Chrome.
- **Commits:** `deb7d1e`, and any later ones: `git log --grep="Decision: D9$"`
- **Looking back:** The Save button touching the goal field came from a negative margin on the goal block that cancelled `space-y-6`. The flex and gap layout in D15 can't do that.

### D10. Publish the agent session logs, scrubbed by a script

- **When:** 2026-12-09
- **Area:** process, privacy
- **Context:** the submission asks for the agent's session logs. The raw Claude Code `.jsonl` is about 7 MB. Besides the conversation it holds account and organization IDs, credential metadata, API request blobs, file backups, 26 screenshots (one of a private chat with the organizer) and tool output that listed my other local projects.
- **Options considered:** export by hand and edit in a text editor; share the raw file; write a small export script with tests.
- **Choice:** `scripts/export-session-log.ts`. It keeps only user and assistant messages (text, tool calls, tool results), drops thinking and images, and scrubs every string before serializing it: home and temp paths, emails, `sk-ant-` keys, GitHub tokens, the git user's name, `--redact` terms (case-insensitive), and UUIDs mapped to stable placeholders. `--drop` replaces whole tool outputs that match a pattern. It writes a `.jsonl` and a readable `.md` into `agent-logs/`.
- **Why:** the session keeps going after the first export, so I'll export it again before submitting. A script makes that repeatable, and its tests pin down the scrubbing rules. The first version scrubbed the serialized JSON, and a name right after a `\n` escape slipped through the word-boundary match. Scrubbing the values before `JSON.stringify` fixed that, and there's a test for it.
- **Agent's role:** Claude Code wrote the script, ran it, grep-scanned the output for my name, email, paths, tokens, the organizer's name, my local project names and profile data, fixed the leaks it found, and listed what was left (tool paths under `~`, my public GitHub handle).
- **Commits:** `527eb20`, `d7de254`, `08d1e8e`, and any later ones: `git log --grep="Decision: D10$"`
- **Looking back:** an automated security review of the commit flagged that only two token shapes were covered and the local username wasn't redacted by itself. I added the common token shapes, `*_KEY=`-style assignments, URL credentials and the username, and the script now prints what it replaced. My own scan commands then leaked two things: my name inside a `\\bName\\b` grep pattern (word boundaries don't match after the `b`), and other project names I'd typed into a check. Redact terms of 5+ characters now match anywhere. The first export, already pushed, has my name once in that grep line. It's the same name as my GitHub handle, so I left history as it is rather than force-push.

### D11. Have a second agent session judge the entry before submitting, then fix what it finds

- **When:** 2026-12-09
- **Area:** process, testing
- **Context:** one session had written the code, the tests and this log, so nothing had been read by anyone who didn't write it.
- **Options considered:** submit as it was; re-read it myself; give a fresh Claude Code session a judge's brief and no memory of the build.
- **Choice:** a fresh session with a brief: read the challenge, run the checks and the app, review the code, this log and the session logs, and change nothing. It reported ranked problems with file and line. I then asked it to fix the five most valuable ones and to restructure the code (D14).
- **Why:** a reader with no stake in the code finds what its author's tests don't. It found client errors returned as 500 (D7), taxonomy parents priced as 26 h steps (D12), a stale flag that could never clear (D13), a fallback that waited twice the timeout (D6) and an export that dropped my mid-turn messages (D10). Trade-off: the fixes come after the first push, so the earlier state stays in the history.
- **Agent's role:** Claude Code on Claude Fable 5.2 did the review and proposed the five fixes. I approved them, asked for the restructure and reported a layout bug I saw in the UI.
- **Commits:** `8b896dd`, `8a43c89`, `02e8559`, `8f59635`, `8547a4f`, `06fc4d9`, `0acb590`, `99a8e32`, `7f510a5`, `08d1e8e`, and any later ones: `git log --grep="Decision: D11$"`
- **Looking back:** A fresh session found real bugs that 61 passing tests had missed. Next time I'd run that review before the first push.

### D12. A skill the developer has counts for its ancestors in the graph

- **When:** 2026-12-09
- **Area:** domain
- **Context:** the review (D11) gave a MySQL developer the stack goal PostgreSQL and got "SQL, level 0 to 3, 26 h" as a step. A stack goal targets every ancestor (D3), and the gap analysis only read the levels the developer typed in.
- **Options considered:** stop targeting ancestors in stack goals; keep a list of graph nodes that are categories and skip them; treat a known skill as proof of its ancestors.
- **Choice:** before comparing, each known skill lends its level to every ancestor the developer didn't list (MySQL 4 gives SQL 4, React.js 4 gives JavaScript 4). A level they stated themselves is never changed. Implied levels count for "already there" and for transfer credit.
- **Why:** it follows the graph instead of a hand-kept category list, and it fixes role goals too: a React developer was told to learn JavaScript from zero. Trade-off: a parent like DevOps is broad, and knowing Bash doesn't prove all of it. Someone who knows nothing under a parent still gets it as a step.
- **Agent's role:** Claude Code found the bug by running the API, proposed the rule and wrote it with tests. I approved the fix.
- **Commits:** `8a43c89`, and any later ones: `git log --grep="Decision: D12$"`
- **Looking back:** Made in the last review, so too early to say. Broad parents like DevOps are the case to watch.

### D13. The profile is the source of truth for progress: lowering a skill reopens its step

- **When:** 2026-12-09
- **Area:** data, domain
- **Context:** finishing a step writes a completion and raises the skill in the profile (D5). The review (D11) finished a step and then removed that skill from the profile. Every re-plan after that came back flagged stale and showed the step as done, because the completion still stood while the profile said the skill was unknown.
- **Options considered:** treat a completion as a floor under the profile, so the higher of the two wins; reject profile edits that go below a completion; let the profile win and void the completion.
- **Choice:** the profile wins. Saving skills deletes any completion above the level now stated, in the same transaction, so the step reopens. The stale check also compares the level each remaining step starts from, not only its target.
- **Why:** what the developer says they know should live in one place, and "I marked that done by mistake" needs a way back. Trade-off: the completion date is lost when a skill is lowered.
- **Agent's role:** Claude Code found the stuck flag with a three-call reproduction, proposed that the profile wins, and wrote the fix and tests. I approved fixing it.
- **Commits:** `02e8559`, and any later ones: `git log --grep="Decision: D13$"`
- **Looking back:** Made in the last review, so too early to say.

### D14. Schemas own the types, routes are versioned plugins, one place maps errors

- **When:** 2026-12-09
- **Area:** architecture, interface
- **Context:** the first build worked but took shortcuts a reader of idiomatic TypeScript would mark. `Level` was a hand-written union beside a looser schema, so parsed input was cast in four places. All routes and the error handler sat in one file. Only `/health` declared a response, against the rule in `CLAUDE.md`. The URLs had no version. I asked for the code to be structured the way an expert in this stack would do it.
- **Options considered:** leave it and note the debt; add response schemas only; restructure the HTTP layer and derive the types.
- **Choice:** `Level`, `SkillLevel`, `TargetSkill` and the profile inputs are inferred from their Zod schemas, and the service takes validated input instead of parsing it again. The HTTP layer is three Fastify plugins (`catalog`, `profiles`, `paths`) registered under `/api/v1`, a `schemas.ts` whose response schemas are checked against the domain types with `satisfies`, and an `errors.ts` that alone picks status codes, also for unknown routes. The store prepares its statements once. `DELETE /api/v1/profiles/:id` is new and cascades to paths and completions.
- **Why:** the compiler now catches a response that drifts from its domain type, and Zod strips anything undeclared before it leaves. A breaking change can ship as `/api/v2` beside `/api/v1`. Trade-off: response shapes are written twice, as domain interfaces and as schemas, with the compiler keeping them in step.
- **Agent's role:** Claude Code proposed the split and wrote it, with the existing tests as the safety net: they pass unchanged apart from the URL prefix. I asked for the restructure, for versioned endpoints and for a way to delete profiles.
- **Commits:** `99a8e32`, `d5409bc`, and any later ones: `git log --grep="Decision: D14$"`
- **Looking back:** The UI was the last part the compiler didn't check; D15 typed it against the same schemas.

### D15. The UI is a flow of three steps, and `tsc` checks it against the API's schemas

- **When:** 2026-12-09
- **Area:** interface
- **Context:** the first UI (D8, D9) showed profile, gaps and path on one page. Using it, I changed the role while the plan made for the old role was still on screen below it, which made no sense. The Save button touched the field above it, the skill fields were the browser's plain datalist, and a profile couldn't be deleted. The review (D11) had also noted that nothing checked the UI's 674 lines of JavaScript.
- **Options considered:** patch the one-page layout; move to a frontend framework; keep the no-build page and turn it into three steps with one on screen.
- **Choice:** three steps: Profile, Gaps, Path. One is on screen, and the goal can only be edited in step 1. After any edit to the profile or the gaps, and while a new goal is being picked, step 3 is locked until the path is updated from step 2. Finishing the last step opens a "Goal reached" dialog once. Skill fields are a small combobox written for this page: type to filter, arrow keys, the ARIA combobox pattern. The header deletes the open profile after a confirmation dialog. The code is ES modules in `public/js`, each with `// @ts-check` and JSDoc types imported from the server's response schemas, and `npm run typecheck` runs `tsc` over them.
- **Why:** the flow follows how the data depends on each other: gaps come from the profile, the path from the gaps, so a plan is never shown beside a goal it wasn't made for. A framework would add a build step for three screens. With the UI typed against `src/http/api-types.ts`, a renamed response field fails the check instead of showing `undefined`. Trade-offs: the UI never shows a stale path, so the API's `stale` flag now only locks the step and relabels a button. The combobox is about 160 lines I own instead of a library.
- **Agent's role:** I described what was wrong from using the page and asked for steps, a searchable skill picker and delete. Claude Code traced the touching button to a negative margin that cancelled the form's spacing, designed the flow and the module split, wrote it, and walked through it in Chrome at desktop and phone width.
- **Commits:** `5708954`, `6aaf5f7`, and any later ones: `git log --grep="Decision: D15$"`
- **Looking back:** Made in the last review, so too early to say.

## Anything else

- **Real API check (2026-12-09):** after the fake-API tests, I ran one path against the real API with my own key. A 6-step full-stack path for a PHP/Laravel profile took 27 s at effort `low`, and Claude wrote guidance for all 6 steps with no fallback. The bridges were specific (Eloquent → Prisma/Drizzle, Blade layouts → `layout.tsx`, MySQL `ON DUPLICATE KEY` → Postgres `ON CONFLICT`), and the Next.js step picked up my Vue.js skill (Nuxt). 27 s is within the 45 s timeout but long to wait in a UI. Next I'd plan the path right away and stream the guidance in afterwards.
