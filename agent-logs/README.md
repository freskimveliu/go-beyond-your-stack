# Agent session logs

These are the Claude Code sessions that built this project, exported by `scripts/export-session-log.ts` and scrubbed before publishing.

| File | What it is |
| --- | --- |
| `session-01.md` | The main session, readable: messages, tool calls, and tool output cut to 1,500 characters. |
| `session-01.jsonl` | The same session as JSON lines, with full tool output. |
| `session-02-subagent.*` | A web-fetch subagent that read the challenge pages. |

The main session was compacted once (the context ran out). The log keeps the messages from both sides of the compaction.

## What the export removes

- Claude Code's internal records: API request blobs, account and organization IDs, credential metadata, file-history backups and injected context.
- Thinking blocks and images. The images were screenshots of my browser and of a private chat with the organizer.
- Two tool outputs, replaced by a note: a listing of my other local projects and a page with my personal profile data.
- Home and temp paths (shown as `~` and `<tmp>`), email addresses, API keys, GitHub tokens, my name and the organizer's name. UUIDs are replaced by placeholders like `uuid-0001`; the same ID always gets the same placeholder.

My GitHub handle stays in, because it's in the repo URL anyway.

## Re-running

```bash
node scripts/export-session-log.ts <session.jsonl> [<subagent.jsonl> ...] --out agent-logs \
  --redact "<name>" --drop "<pattern of a tool output to remove>"
```
