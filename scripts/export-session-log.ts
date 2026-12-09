/**
 * Exports a Claude Code session log for review, without personal data.
 *
 *   node scripts/export-session-log.ts <session.jsonl> [more.jsonl ...] --out agent-logs \
 *     [--redact "Some Name" ...] [--drop "regex" ...]
 *
 * Keeps only user and assistant messages (text, tool calls, tool results),
 * including what the developer typed while the agent was working. Drops
 * Claude Code's internal records (API request blobs, account and credential
 * metadata, file backups, injected context), thinking blocks and images. Then
 * scrubs home and temp paths, emails, UUIDs (replaced by stable placeholders so
 * the structure still links up), API keys and tokens of common shapes, the
 * local username, the git user's name and any
 * `--redact` terms (case-insensitive). `--drop` removes whole tool outputs that
 * match a pattern, for listings or pages that shouldn't be published at all.
 * Writes a scrubbed .jsonl and a readable .md per input.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, userInfo } from "node:os";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";

type Block = Record<string, unknown> & { type?: string };
interface Exported {
  type: "user" | "assistant";
  timestamp: string | null;
  sidechain: boolean;
  /** Set on a message the developer sent while the agent was in the middle of a turn. */
  midTurn?: true;
  content: Block[];
}

const MAX_RESULT_CHARS_IN_MARKDOWN = 1_500;

/** Secret shapes, most specific first. Each match is replaced and counted. */
const SECRET_RULES: readonly (readonly [label: string, pattern: RegExp, replacement: string])[] = [
  ["anthropic key", /sk-ant-[A-Za-z0-9_-]+/g, "[api-key]"],
  ["openai-style key", /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/g, "[api-key]"],
  ["github token", /\b(?:gh[pousr]_[A-Za-z0-9*]{4,}|github_pat_[A-Za-z0-9_]{20,})/g, "[github-token]"],
  ["aws key id", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, "[aws-key]"],
  ["slack token", /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, "[slack-token]"],
  ["npm token", /\bnpm_[A-Za-z0-9]{30,}/g, "[npm-token]"],
  ["bearer token", /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{12,}/g, "$1 [token]"],
  ["url credentials", /(\w+:\/\/)[^/@\s"']+@/g, "$1[credentials]@"],
  ["secret assignment", /\b([A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)[A-Z0-9_]*)=(?!\s|$|\.\.\.|\[)([^\s"'`]+)/g, "$1=[secret]"],
];

export interface Scrubber {
  (text: string): string;
  /** How many secrets of each kind were replaced so far. */
  readonly secretCounts: ReadonlyMap<string, number>;
}

export function scrubber(extraTerms: readonly string[]): Scrubber {
  const home = homedir();
  const user = userInfo().username;
  const gitName = gitConfig("user.name");
  const names = [
    ...extraTerms,
    // The local username also shows up outside paths (ls owner column, slugified folder names).
    user,
    ...(gitName ? [gitName, ...gitName.split(/\s+/).filter((part) => part.length >= 3)] : []),
  ];
  const uuids = new Map<string, string>();
  const secretCounts = new Map<string, number>();

  const scrub = (text: string): string => {
    let out = text
      .replaceAll(home, "~")
      .replaceAll(`-Users-${user}-`, "-home-")
      .replaceAll(`-home-${user}-`, "-home-")
      .replace(/\/(?:private\/)?tmp\/claude-\d+/g, "<tmp>");
    for (const [label, pattern, replacement] of SECRET_RULES) {
      out = out.replace(pattern, (...match) => {
        secretCounts.set(label, (secretCounts.get(label) ?? 0) + 1);
        return replacement.replace("$1", String(match[1] ?? ""));
      });
    }
    out = out
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
      .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, (id) => {
        const key = id.toLowerCase();
        if (!uuids.has(key)) uuids.set(key, `uuid-${String(uuids.size + 1).padStart(4, "0")}`);
        return uuids.get(key)!;
      });
    for (const name of names) {
      // Terms of 5+ characters match anywhere, so "\\bName\\b" in a regex or "name-front-web" can't hide them.
      // Shorter ones need word boundaries to avoid eating parts of ordinary words.
      const body = escapeRegExp(name);
      out = out.replace(new RegExp(name.length >= 5 ? body : `\\b${body}\\b`, "gi"), "[redacted]");
    }
    return out;
  };
  return Object.assign(scrub, { secretCounts });
}

/** Applies `scrub` to every string inside a value, before it's serialized (so "\\n" escapes can't hide words). */
export function scrubDeep<T>(value: T, scrub: (text: string) => string): T {
  if (typeof value === "string") return scrub(value) as T;
  if (Array.isArray(value)) return value.map((item) => scrubDeep(item, scrub)) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, scrubDeep(item, scrub)])) as T;
  }
  return value;
}

const DROPPED = "[tool output removed from this export: it listed local files or personal profile data]";

function resultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return (content as Block[]).map((b) => (typeof b.text === "string" ? b.text : "")).join("\n");
  return "";
}

function gitConfig(key: string): string | null {
  try {
    return execFileSync("git", ["config", key], { encoding: "utf8" }).trim() || null;
  } catch {
    return null;
  }
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanBlock(block: Block, drop: readonly RegExp[] = []): Block | null {
  switch (block.type) {
    case "text":
      return { type: "text", text: block.text };
    case "tool_use":
      return { type: "tool_use", id: block.id, name: block.name, input: block.input };
    case "tool_result": {
      if (drop.some((pattern) => pattern.test(resultText(block.content)))) {
        return { type: "tool_result", tool_use_id: block.tool_use_id, is_error: false, content: DROPPED };
      }
      const content = Array.isArray(block.content)
        ? (block.content as Block[]).map((b) => cleanBlock(b)).filter((b): b is Block => b !== null)
        : block.content;
      return { type: "tool_result", tool_use_id: block.tool_use_id, is_error: block.is_error ?? false, content };
    }
    case "image":
      return { type: "text", text: "[image removed]" };
    case "thinking":
    case "redacted_thinking":
      return null;
    default:
      return { type: block.type ?? "unknown" };
  }
}

/** Who said what in a raw record, or null for one of Claude Code's internal records. */
function spoken(record: Record<string, unknown>): Pick<Exported, "type" | "midTurn"> & { content: unknown } | null {
  if ((record.type === "user" || record.type === "assistant") && !record.isMeta) {
    return { type: record.type, content: (record.message as { content?: unknown } | undefined)?.content };
  }
  // A message typed while the agent was working isn't stored as a user turn. It is a queued
  // command, a record kind that also carries task notifications and subagent reports.
  const queued = record.type === "attachment" ? (record.attachment as Block & { origin?: { kind?: unknown } } | undefined) : undefined;
  if (queued?.type === "queued_command" && queued.origin?.kind === "human") {
    return { type: "user", midTurn: true, content: queued.prompt };
  }
  return null;
}

export function extract(jsonl: string, drop: readonly RegExp[] = []): Exported[] {
  const records: Exported[] = [];
  for (const line of jsonl.split("\n")) {
    if (!line.trim()) continue;
    const record = JSON.parse(line) as Record<string, unknown>;
    const said = spoken(record);
    if (!said) continue;
    const raw = typeof said.content === "string" ? [{ type: "text", text: said.content }] : (said.content as Block[] | undefined) ?? [];
    const content = raw.map((b) => cleanBlock(b, drop)).filter((b): b is Block => b !== null);
    if (content.length === 0) continue;
    records.push({
      type: said.type,
      timestamp: typeof record.timestamp === "string" ? record.timestamp : null,
      sidechain: record.isSidechain === true,
      ...(said.midTurn && { midTurn: true }),
      content,
    });
  }
  return records;
}

function toMarkdown(title: string, records: readonly Exported[]): string {
  const lines = [`# ${title}`, "", "Scrubbed export of a Claude Code session. See README.md in this folder for what was removed.", ""];
  for (const record of records) {
    for (const block of record.content) {
      if (block.type === "text" && typeof block.text === "string" && block.text.trim()) {
        const who = record.type === "user" ? "**Developer**" : "**Claude Code**";
        const when = record.midTurn ? "sent while Claude Code was working · " : "";
        lines.push(`${who} · ${when}${record.timestamp ?? ""}`, "", block.text.trim(), "");
      } else if (block.type === "tool_use") {
        const input = JSON.stringify(block.input);
        lines.push(`> 🔧 \`${String(block.name)}\` ${input.length > 300 ? `${input.slice(0, 300)}…` : input}`, "");
      } else if (block.type === "tool_result") {
        const text = resultText(block.content);
        const shown = text.length > MAX_RESULT_CHARS_IN_MARKDOWN ? `${text.slice(0, MAX_RESULT_CHARS_IN_MARKDOWN)}\n… (${text.length} chars)` : text;
        lines.push("<details><summary>result</summary>", "", "```", shown.replaceAll("```", "ˋˋˋ"), "```", "</details>", "");
      }
    }
  }
  return lines.join("\n");
}

function main(): void {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: "string", default: "agent-logs" },
      redact: { type: "string", multiple: true, default: [] },
      drop: { type: "string", multiple: true, default: [] },
    },
  });
  if (positionals.length === 0) {
    console.error("usage: node scripts/export-session-log.ts <session.jsonl> [...] --out <dir> [--redact <term> ...]");
    process.exit(1);
  }
  const scrub = scrubber(values.redact);
  const drop = values.drop.map((pattern) => new RegExp(pattern));
  mkdirSync(values.out, { recursive: true });
  for (const [index, file] of positionals.entries()) {
    const name = `session-${String(index + 1).padStart(2, "0")}${basename(file).startsWith("agent-") ? "-subagent" : ""}`;
    const records = scrubDeep(extract(readFileSync(file, "utf8"), drop), scrub);
    writeFileSync(join(values.out, `${name}.jsonl`), records.map((r) => JSON.stringify(r)).join("\n") + "\n");
    writeFileSync(join(values.out, `${name}.md`), toMarkdown(name, records));
    console.log(`${name}: ${records.length} messages`);
  }
  if (scrub.secretCounts.size > 0) {
    console.warn("Replaced secret-shaped strings (check the source session too):");
    for (const [label, count] of scrub.secretCounts) console.warn(`  ${label}: ${count}`);
  }
}

if (import.meta.main) main();
