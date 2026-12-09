# Work log

Decisions that shaped this solution, and why. Each decision has an ID, and every commit that carries it out ends with a `Decision: Dn` trailer. Check with `git log --grep="Decision: D3" --oneline`.

This is a late entry. The organizers extended the deadline to 14 Dec 2026, so "When" gives the real date instead of a hackathon day.

## About your build

| | |
|---|---|
| Stack you built in | TypeScript (Node.js 24) |
| Interface (API, CLI, UI, other) | JSON API (Fastify) and a small web UI served by the same process |
| Coding agent(s) and model(s) | Claude Code, Claude Opus 5.5 |
| LLM used in the agent feature | Claude Opus 5.5 through `@anthropic-ai/sdk`, with a rule-based fallback |
| Extensions built, if any | |

## Decisions

### D1. TypeScript on Node 24 with no build step: Fastify, Zod, node:sqlite, node:test

- **When:** 2026-12-09
- **Area:** architecture, tooling
- **Context:** my home stack is PHP and Laravel. My distance is "close", so I could pick TypeScript (Node.js) or Python. Judges score how idiomatic the code is in the chosen stack, so the toolchain should look like current Node practice, not PHP written in TypeScript.
- **Options considered:** Python with FastAPI; TypeScript compiled with `tsc` or `tsx`, Express and Prisma; TypeScript run directly by Node 24 (type stripping), Fastify with Zod schemas, built-in `node:sqlite` and `node:test`.
- **Choice:** TypeScript, run directly by Node 24, with Fastify 5 and `fastify-type-provider-zod`, `node:sqlite` and `node:test`.
- **Why:** TypeScript is the more useful second stack next to my Laravel and frontend work. Node 24 runs `.ts` files itself, so there is no build step or dist folder. One Zod schema validates requests and types the handlers. Using built-in SQLite and the built-in test runner keeps dependencies to five. Trade-off: type stripping forbids enums, namespaces and parameter properties, and imports need `.ts` extensions, which is less familiar. I accepted that because it's where Node is going.
- **Agent's role:** I chose the language. Claude Code checked which Node versions were installed (24 was available), looked up current package versions, proposed the runtime and libraries, and scaffolded the project with a health-check test.
- **Commits:** see `git log --grep="Decision: D1"`
- **Looking back:**

### D2. Give the coding agent written rules and hard guardrails from the first commit

- **When:** 2026-12-09
- **Area:** agent setup
- **Context:** most of the code is written by Claude Code, and reviewers trace decisions through the git history. Rules the agent only hears once in chat get lost between sessions.
- **Options considered:** prompt each session by hand; a `CLAUDE.md` only; a `CLAUDE.md` plus `.claude/settings.json` permission rules.
- **Choice:** a `CLAUDE.md` with stack rules, layout, commands and working rules (work log, trailers, no secrets, LLM fallback), plus `.claude/settings.json` that **denies** force-push, rebase, amend, hard reset and reading `.env`, and pre-allows the check commands.
- **Why:** the deny rules make the history rule enforced rather than requested, and keep secrets out of the agent's context. Pre-allowing `npm run check` lets the agent run it before every commit without asking. Trade-off: if I ever need to fix a commit, I do it by hand.
- **Agent's role:** Claude Code drafted both files from the challenge brief and the work log template. I keep them up to date as the rules change.
- **Commits:** see `git log --grep="Decision: D2"`
- **Looking back:**

## Anything else
