import assert from "node:assert/strict";
import { homedir, userInfo } from "node:os";
import { test } from "node:test";
import { extract, scrubDeep, scrubber } from "../scripts/export-session-log.ts";

const line = (record: object) => JSON.stringify(record);

test("keeps conversation and tool calls, drops internal records, thinking and images", () => {
  const jsonl = [
    line({ type: "api-request", account: { id: "secret" } }),
    line({ type: "user", isMeta: true, message: { content: "injected context" } }),
    line({ type: "user", timestamp: "t1", message: { content: [{ type: "text", text: "hi" }, { type: "image", source: { data: "AAAA" } }] } }),
    line({
      type: "assistant",
      timestamp: "t2",
      message: { content: [{ type: "thinking", thinking: "x", signature: "sig" }, { type: "tool_use", id: "toolu_1", name: "Bash", input: { command: "ls" } }] },
    }),
    line({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "toolu_1", content: "secret listing" }] } }),
  ].join("\n");

  const records = extract(jsonl, [/secret listing/]);
  assert.equal(records.length, 3);
  assert.deepEqual(records[0]!.content, [{ type: "text", text: "hi" }, { type: "text", text: "[image removed]" }]);
  assert.deepEqual(records[1]!.content, [{ type: "tool_use", id: "toolu_1", name: "Bash", input: { command: "ls" } }]);
  assert.match(String(records[2]!.content[0]!.content), /removed from this export/);
});

test("keeps what the developer typed while the agent was working, and no other queued record", () => {
  const queued = (attachment: object) => line({ type: "attachment", timestamp: "t3", attachment: { type: "queued_command", commandMode: "prompt", ...attachment } });
  const jsonl = [
    queued({ origin: { kind: "human" }, prompt: "use Tailwind for the UI" }),
    queued({ origin: { kind: "human" }, prompt: [{ type: "text", text: "see this" }, { type: "image", source: { data: "AAAA" } }] }),
    queued({ origin: { kind: "peer", body: "subagent report" }, prompt: "a subagent's report" }),
    queued({ origin: { kind: "task-notification" }, commandMode: "task-notification", prompt: "<task-notification>done</task-notification>" }),
    line({ type: "attachment", attachment: { type: "hook_success", stdout: "ok" } }),
  ].join("\n");

  assert.deepEqual(extract(jsonl), [
    { type: "user", timestamp: "t3", sidechain: false, midTurn: true, content: [{ type: "text", text: "use Tailwind for the UI" }] },
    {
      type: "user",
      timestamp: "t3",
      sidechain: false,
      midTurn: true,
      content: [{ type: "text", text: "see this" }, { type: "text", text: "[image removed]" }],
    },
  ]);
});

test("scrubs paths, emails, tokens, ids and names, even right after an escaped newline", () => {
  const scrub = scrubber(["Jane Example", "Jane"]);
  const record = {
    text: `cd ${homedir()}/x; mail jane@example.com; key sk-ant-abc_123; token gho_abcd1234`,
    nested: ["Full name\nJane Example", "id 123e4567-e89b-12d3-a456-426614174000 and 123E4567-E89B-12D3-A456-426614174000"],
  };
  const out = JSON.stringify(scrubDeep(record, scrub));
  for (const leak of [homedir(), "jane@example.com", "sk-ant-abc", "gho_abcd", "Jane", "123e4567"]) {
    assert.ok(!out.includes(leak), `${leak} should be scrubbed`);
  }
  assert.match(out, /uuid-0001 and uuid-0001/, "the same id maps to the same placeholder");
});

test("long redact terms match inside regex escapes and compound names", () => {
  const scrub = scrubber(["Acmecorp", "Bo"]);
  assert.equal(scrub("grep '\\bAcmecorp\\b' ~/acmecorp-front-web; Bo, Bob"), "grep '\\b[redacted]\\b' ~/[redacted]-front-web; [redacted], Bob");
});

test("scrubs common secret shapes and the local username, and counts the secrets", () => {
  const scrub = scrubber([]);
  const user = userInfo().username;
  const fake = {
    pat: `github_pat_${"A".repeat(30)}`,
    aws: `AKIA${"B".repeat(16)}`,
    slack: `xoxb-${"1".repeat(12)}`,
    npm: `npm_${"c".repeat(36)}`,
    openai: `sk-proj-${"d".repeat(24)}`,
    bearer: `Authorization: Bearer ${"e".repeat(20)}`,
    url: "https://bob:hunter2@example.org/repo.git",
    env: "DB_PASSWORD=hunter2 STRIPE_SECRET_KEY=whsec_123",
    owner: `-rw-r--r--  1 ${user}  staff  10 Dec  9 a.txt`,
  };
  const out = JSON.stringify(scrubDeep(fake, scrub));
  for (const leak of ["AAAAAAAAAA", "BBBBBBBBBB", "111111111111", "cccccccccc", "dddddddddd", "eeeeeeeeee", "hunter2", "whsec_123", user]) {
    assert.ok(!out.includes(leak), `${leak} should be scrubbed`);
  }
  assert.match(out, /Bearer \[token\]/);
  assert.match(out, /https:\/\/\[credentials\]@example\.org/);
  assert.equal(scrub.secretCounts.get("secret assignment"), 2);
  assert.equal(scrubDeep("ANTHROPIC_API_KEY=... and API_KEY=", scrub), "ANTHROPIC_API_KEY=... and API_KEY=", "placeholders stay readable");
});
