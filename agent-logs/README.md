# Agent session logs

These are the Claude Code sessions that built this project, exported by `scripts/export-session-log.ts` and scrubbed before publishing.

| File | What it is |
| --- | --- |
| `session-01.md` | The session that built the first version, readable: messages, tool calls, and tool output cut to 1,500 characters. |
| `session-01.jsonl` | The same session as JSON lines, with full tool output. |
| `session-02-subagent.*` | A web-fetch subagent that read the challenge pages. |

The main session was compacted once (the context ran out). The log keeps the messages from both sides of the compaction.

Messages I typed while the agent was in the middle of a turn are marked "sent while Claude Code was working" in the `.md` and `"midTurn": true` in the `.jsonl`. Claude Code stores these apart from ordinary turns, and the first export left them out. It also stopped 22 minutes before the session ended. Both are fixed in this export.

## What the export removes

- Claude Code's internal records: API request blobs, account and organization IDs, credential metadata, file-history backups and injected context.
- Thinking blocks and images. The images were screenshots of my browser and of a private chat with the organizer.
- Two tool outputs, replaced by a note: a listing of my other local projects and a page with my personal profile data.
- Home and temp paths (shown as `~` and `<tmp>`), email addresses, my local username (also my GitHub handle, so repo URLs read `github.com/[redacted]/…`), my name, the organizer's name and the names of my other local projects.
- Secret-shaped strings: Anthropic, OpenAI-style, GitHub, AWS, Slack and npm tokens, `Bearer` headers, credentials in URLs and `*_KEY=` / `*_TOKEN=` / `*_SECRET=` / `*_PASSWORD=` values. The script prints how many it replaced. In this session they were all test strings and placeholders; the real API key was only ever read inside a process, never printed.
- UUIDs, replaced by placeholders like `uuid-0001`. The same ID always gets the same placeholder.

## Re-running

```bash
node scripts/export-session-log.ts <session.jsonl> [<subagent.jsonl> ...] --out agent-logs \
  --redact "<name>" --drop "<pattern of a tool output to remove>"
```
