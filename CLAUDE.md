# Learning paths service: notes for coding agents

A service that takes a developer's skills and a goal (role, project or stack) and returns a learning path they can work through step by step. It's an entry for Proxify's "Go beyond your stack" challenge. The full brief is in `docs/CHALLENGE.md`.

## Stack (fixed: the challenge discards entries in other stacks)

- TypeScript on **Node.js 24**. Node runs `.ts` files directly (type stripping), so there is no build step.
- Fastify 5 with `fastify-type-provider-zod`. Every route declares Zod schemas for its body, params and response.
- Storage uses the built-in `node:sqlite` (`DatabaseSync`).
- Tests use the built-in `node:test` and `node:assert/strict`. HTTP tests use `app.inject()`, not a real port.
- The LLM is `@anthropic-ai/sdk`, model `claude-opus-5-5` by default (`LLM_MODEL` overrides it).

## Commands

- `npm run dev`: start with watch mode (port 3000).
- `npm test`: run all tests.
- `npm run typecheck`: run `tsc --noEmit` for the service (`tsconfig.json`) and for the UI's JavaScript (`tsconfig.ui.json`).
- `npm run check`: typecheck and tests. Run this before every commit.
- Git hooks in `.githooks/` (`npm install` turns them on): `pre-commit` runs `npm run check`, and `commit-msg` rejects a `Decision: Dn` line whose entry isn't in the staged work log. Never skip them with `--no-verify`.

If `node --version` is below 24, use the version in `.nvmrc` (`nvm use`).

## TypeScript rules that type stripping enforces

- Relative imports end in `.ts`, as in `import { x } from "./x.ts"`.
- Use `import type` for type-only imports (`verbatimModuleSyntax`).
- Don't use `enum`, `namespace` or constructor parameter properties (`erasableSyntaxOnly`). Use string-literal unions and `as const` objects instead.

## Layout

- `src/domain/`: pure logic, with no I/O and no Fastify. It covers the skill graph, goals, gap analysis, learning path and progress. Most tests live here.
- `src/agent/`: the LLM feature. Every LLM call has a deterministic fallback, and the result records which one produced it (`source: "llm" | "fallback"`) and why. A path with no steps asks no one and says so (`source: "none"`).
- `src/storage/`: SQLite repositories.
- `src/service.ts`: the use cases. Each method loads what it needs, runs domain logic and saves. It takes input the HTTP layer has already validated.
- `src/http/`: `app.ts` builds the Fastify app; `routes/` holds one plugin per resource, registered under `/api/v1`; `schemas.ts` holds the response schemas, each checked against its domain type with `satisfies`, and `api-types.ts` exports their inferred types for the UI; `errors.ts` is the only place that picks a status code. Routes stay thin and call the service.
- `public/`: the web UI, with no framework and no build step for the JavaScript. `index.html` holds the markup of the three steps. `js/main.js` owns the state and decides which step is on screen; `js/views/` draws one step each and reports what the developer did through callbacks; `js/api.js` is the only module that calls the API. Every module starts with `// @ts-check` and takes its types from `src/http/api-types.ts` through JSDoc `@import`, so `npm run typecheck` covers it. Text from the API goes into the DOM as text nodes through `el()`, never as HTML. Styling is Tailwind utility classes: `public/styles.css` is generated from `src/ui/styles.css` (`npm run build:css`) and git-ignored. Write class names as complete string literals so Tailwind can find them.
- `data/skills.json`: the skill graph from the starter kit. Don't edit it.

## Working rules

- **Work log:** each real decision gets an entry `Dn` in `.worklog/README.md`. Add it in the same commit as the first code that carries it out, never afterwards. Every commit that carries out a decision ends with a `Decision: Dn` trailer line.
- **Git history:** never squash, rebase, amend or force-push. Reviewers trace decisions through the history.
- **Secrets:** never commit or store keys, tokens or `.env` values. The service must start and work without `ANTHROPIC_API_KEY` by using the fallback.
- **LLM failures:** treat timeouts, rate limits, refusals, missing credentials and invalid output as normal. Map each to a reason, fall back, and test it with a fake client. Never call the real API from tests.
- No client code or client data anywhere: no examples, fixtures or seed data from real clients.
