# Learning paths

A service that takes a developer's current skills and a goal (a role, a new stack or a project) and returns a personal learning path they can work through step by step. It says what to learn, in what order, how long it will take and what they can skip because they already know it from another stack. Claude then writes guidance for each step in terms of what the developer already knows.

Built for Proxify's **"Go beyond your stack"** challenge. The brief is in [`docs/CHALLENGE.md`](docs/CHALLENGE.md), and the decisions behind the build are in [`.worklog/README.md`](.worklog/README.md).

**Stack: TypeScript on Node.js 24**, with Fastify 5, Zod 4, the built-in `node:sqlite` and `node:test`, and `@anthropic-ai/sdk`. The web UI is plain ES modules styled with Tailwind CSS 4. My home stack is PHP and Laravel.

**Demo video:** [youtu.be/E4QGPfkwYDI](https://youtu.be/E4QGPfkwYDI) (2 min 14 s, screen recording of the web UI; the same file is in [`docs/demo/`](docs/demo/learning-paths-demo.mp4)). It shows the five capabilities with a real Claude call, then the same path when the LLM call times out. The two waits for Claude play 12× faster, with a real-time clock on screen.

## Run it locally

Requirements: Node.js 24 or later (`nvm use` reads `.nvmrc`) and npm.

```bash
npm install
npm run dev          # builds the CSS, then serves http://127.0.0.1:3000
```

`npm run dev` and `npm start` build `public/styles.css` from `src/ui/styles.css` with the Tailwind CLI first. Use `npm run watch:css` in a second terminal while editing the UI.

Open <http://127.0.0.1:3000> for the web UI. Data goes to `./learning-paths.db` (SQLite, git-ignored).

### The web UI

The UI is a flow of three steps, with one on screen at a time:

1. **Profile**: name, experience, weekly hours, the skills you have and your goal. Skill fields search the graph as you type.
2. **Gaps**: what the goal needs that you don't have yet, with hours and what transfers from your skills. Add a skill or remove one.
3. **Path**: the steps in order, the coach's advice for each, and your progress. Only the step to do next is open.

The goal can only be changed in step 1. After any change to the profile or the gaps, step 3 stays locked until you update the path from step 2, so a plan is never shown next to a goal it wasn't made for. The header switches between saved profiles and deletes the open one.

### The LLM feature

Claude personalizes each step. The SDK finds credentials on its own:

```bash
ant auth login       # or: export ANTHROPIC_API_KEY=...  (or put it in .env, see .env.example)
npm run dev
```

`npm run dev` and `npm start` load `.env` when it exists (Node's `--env-file-if-exists`). `.env` is git-ignored.

Without credentials the service still works. Every path gets rule-based guidance, and the UI shows why (for example "Rule-based guidance: no valid API credentials"). To force that mode, set `LLM_MODE=off`.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` / `HOST` | `3000` / `127.0.0.1` | Where the server listens |
| `DATABASE_PATH` | `./learning-paths.db` | SQLite file (`:memory:` works too) |
| `LLM_MODE` | `claude` | `claude` or `off` (rules only) |
| `LLM_MODEL` | `claude-opus-5-5` | Model for the coach |
| `LLM_EFFORT` | `low` | `low`, `medium` or `high` thinking effort |
| `LLM_TIMEOUT_MS` | `45000` | How long to wait for Claude before falling back. One attempt, no retry |
| `LOG_LEVEL` | `info` | Pino log level |

### See the fallback

A failed LLM call never fails the request. The path is still planned, each step gets rule-based advice, and the badge above the steps says why. To watch it happen:

| Start with | What fails | Badge |
|---|---|---|
| `LLM_MODE=off npm start` | Nothing is called | Rule-based guidance · LLM switched off |
| `ANTHROPIC_API_KEY=wrong npm start` | The API answers 401 | Rule-based guidance · no API credentials |
| `LLM_TIMEOUT_MS=1 npm start` (with a working key) | The call times out | Rule-based guidance · LLM call timed out |

The same reason is in the API response at `path.personalization.reason`. The other reasons (`rate_limited`, `overloaded`, `network`, `refusal`, `truncated`, `invalid_output`, `bad_request`) are covered by `test/coach.test.ts`, which runs the real SDK client against a fake HTTP layer.

### Checks

```bash
npm test             # node:test, all offline: the LLM is faked at the HTTP layer
npm run typecheck    # tsc --noEmit, for the service and for the UI's JavaScript (JSDoc types)
npm run check        # both
```

`npm install` also turns on the git hooks in `.githooks/`: `pre-commit` runs `npm run check`, and `commit-msg` rejects a `Decision: Dn` trailer that has no entry in the work log staged with it.

## The five core capabilities

| Capability | Where | What it does |
|---|---|---|
| **Skill profile** | `src/domain/profile.ts`, `goals.ts` | Stores skills with levels 1–5, years of experience, weekly hours and a goal. The goal is a role from the catalog, a stack (a skill from the graph plus its ancestors and companions) or a project with chosen skills. |
| **Gap analysis** | `src/domain/gap-analysis.ts` | Starts from `data/skills.json` and lists target skills minus known levels, priced in hours. Knowing an ancestor (JavaScript → TypeScript) or a skill in the same concept family (Laravel → Express.js, MySQL → PostgreSQL) lowers the cost and says what to skim. Gaps can be added or removed by hand. |
| **Learning path** | `src/domain/learning-path.ts` | One step per gap, in prerequisite order (graph parents plus a few extra rules such as Docker before Kubernetes), keeping the goal's priority. Gives hours per step and total weeks at your weekly pace. |
| **Progress check** | `src/domain/progress.ts` | Shows what's done, what's next, what's blocked and why, and the hours and weeks left. Progress is stored per skill, so it survives a re-plan. When the profile changes, the path is flagged stale, and a re-plan explains what was added, dropped, retargeted and kept. |
| **Agent feature** | `src/agent/` | Claude Opus 5.5 writes guidance for every step: a summary, a "bridge" from what you know, exercises and topics to skip. The answer is checked against a Zod schema, and any failure (credentials, rate limit, overload, timeout, network, refusal, truncation, invalid output) falls back to rule-based guidance with the reason recorded and shown. |

## API

Every route is under `/api/v1`, so a breaking change can ship as `/api/v2` beside it. Bodies are JSON. Requests and responses are both declared as Zod schemas: a response only contains the fields its schema names.

| Method | Path | |
|---|---|---|
| `GET` | `/api/v1/skills` | The skill graph |
| `GET` | `/api/v1/roles` | Role catalog |
| `GET` / `POST` | `/api/v1/profiles` | List or create profiles |
| `GET` / `PATCH` / `DELETE` | `/api/v1/profiles/:id` | Read, update or delete a profile. `PATCH` takes any of name, experience, hours, skills, goal and `gapOverrides`. `DELETE` also removes its paths and progress |
| `GET` | `/api/v1/profiles/:id/gaps` | Gap analysis |
| `POST` | `/api/v1/profiles/:id/path` | Plan a new path version (personalized), with the change from the last one |
| `GET` | `/api/v1/profiles/:id/path` | Current path, progress and `stale` |
| `GET` | `/api/v1/profiles/:id/progress` | Progress report and `stale` |
| `POST` | `/api/v1/profiles/:id/path/steps/:stepId/complete` | Mark a step done; raises the skill on the profile |

Errors always look like `{ "error": "<code>", "message": "…" }`:

| Status | When | `error` |
|---|---|---|
| 400 | The body or a parameter doesn't match its schema, or the JSON is malformed | `invalid_request` |
| 404 | No such profile, path or route | `not_found` |
| 413 | The body is over 1 MB | `payload_too_large` |
| 422 | The request is well-formed but names an unknown skill, role or step, or a step that still waits for a prerequisite | `unknown_skill`, `unknown_role`, `unknown_step`, `step_blocked` |

A walk through the five capabilities with curl (needs `jq`):

```bash
API=localhost:3000/api/v1
ID=$(curl -s -X POST $API/profiles -H 'content-type: application/json' -d '{
  "name": "Sample", "yearsExperience": 8, "hoursPerWeek": 6,
  "skills": [{"skillId": 1, "level": 5}, {"skillId": 4, "level": 4}],
  "goal": {"kind": "stack", "skillId": 163}
}' | jq -r .id)                                             # 1. profile: PHP 5, Laravel 4, goal Nest.js

curl -s $API/profiles/$ID/gaps | jq '.gaps[] | {skill, estimatedHours}'            # 2. gaps
curl -s -X POST $API/profiles/$ID/path | jq '.path.personalization, .progress.summary'  # 3. path, 5. coach
STEP=$(curl -s $API/profiles/$ID/progress | jq -r .next.id)
curl -s -X POST $API/profiles/$ID/path/steps/$STEP/complete | jq .progress.summary  # 4. step done, what's next

curl -s -X PATCH $API/profiles/$ID -H 'content-type: application/json' \
  -d '{"goal": {"kind": "role", "roleId": "fullstack-typescript"}}' > /dev/null
curl -s $API/profiles/$ID/progress | jq .stale                                    # true: the goal changed
curl -s -X POST $API/profiles/$ID/path | jq -r .change.summary                    # what the re-plan changed
```

## What leaves the machine

Only the LLM call does. It sends the developer's skill names and levels, years of experience, the goal and the planned steps to the Anthropic API. It never sends the profile name. With `LLM_MODE=off`, nothing leaves the machine. There are no other network calls.

## Layout

```
src/domain/    pure logic: skill graph, catalog, goals, gaps, path, progress
src/agent/     Claude coach, rule-based coach, fallback wrapper, error mapping
src/storage/   node:sqlite store
src/http/      Fastify app, route plugins (routes/), response schemas and their types, error mapping
src/service.ts use cases: load, run domain logic, save
public/        web UI: index.html, and ES modules in js/ (one per step in js/views/);
               tsc checks them against the API's response types; styles.css is built by Tailwind
src/ui/        Tailwind entry stylesheet
data/          skills.json from the starter kit
test/          node:test suites
```

## Agent setup

The Claude Code sessions that built this are in [`agent-logs/`](agent-logs/), scrubbed of personal data by `scripts/export-session-log.ts`. Decisions are in [`.worklog/README.md`](.worklog/README.md), and each commit that carries one has a `Decision: Dn` trailer.


The project was built with Claude Code. [`CLAUDE.md`](CLAUDE.md) holds the rules the agent follows: stack constraints, layout, work log and commit trailers, no secrets and LLM fallbacks. [`.claude/settings.json`](.claude/settings.json) denies force-push, rebase, amend, hard reset and reading `.env`.
