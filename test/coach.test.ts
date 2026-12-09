import Anthropic from "@anthropic-ai/sdk";
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ClaudeCoach } from "../src/agent/claude-coach.ts";
import type { Coach, CoachContext } from "../src/agent/coach.ts";
import { classifyLlmError } from "../src/agent/failure.ts";
import { FallbackCoach } from "../src/agent/fallback-coach.ts";
import { analyzeGaps } from "../src/domain/gap-analysis.ts";
import { resolveGoal } from "../src/domain/goals.ts";
import { planPath } from "../src/domain/learning-path.ts";
import { graph, skills } from "./helpers.ts";

const goal = resolveGoal({ kind: "role", roleId: "node-backend" }, graph);
const known = skills({ PHP: 5, Laravel: 4, MySQL: 4, JavaScript: 3 });
const { steps } = planPath(analyzeGaps({ skills: known, goal, gapOverrides: { added: [], removed: [] } }, graph), graph, 5);
const context: CoachContext = {
  yearsExperience: 8,
  knownSkills: known.map((s) => ({ skill: graph.require(s.skillId).name, level: s.level })),
  goal: { kind: goal.kind, title: goal.title, description: null },
};

type Handler = (body: Record<string, unknown>, signal: AbortSignal | null | undefined) => Promise<Response> | Response;

/**
 * The coach under test builds its real SDK client, with its own timeout and retry
 * policy. Only the HTTP layer is replaced by a function, so no request leaves the process.
 */
function coachWith(handler: Handler, timeoutMs = 2_000) {
  const calls: Record<string, unknown>[] = [];
  const claude = new ClaudeCoach({
    model: "claude-opus-5-5",
    timeoutMs,
    client: {
      apiKey: "test-key-not-real",
      fetch: async (_url, init) => {
        const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
        calls.push(body);
        return handler(body, init?.signal);
      },
    },
  });
  return { coach: new FallbackCoach(claude), calls };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function message(text: string, stopReason = "end_turn"): Response {
  return json(200, {
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-opus-5-5",
    content: [{ type: "text", text }],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 10, output_tokens: 10 },
  });
}

function apiError(status: number, type: string): Response {
  return json(status, { type: "error", error: { type, message: `simulated ${type}` } });
}

function guidanceFor(stepIds: string[]) {
  return {
    steps: stepIds.map((stepId) => ({
      stepId,
      summary: `  Focus on ${stepId}.  `,
      bridge: "Laravel middleware ≈ Express middleware",
      exercises: ["one", "two", "three", "four", "five"],
      skip: ["MVC basics"],
    })),
  };
}

/** Matches the schema, says nothing: what a model returns when it gives up politely. */
function blankGuidanceFor(stepIds: string[]) {
  return { steps: stepIds.map((stepId) => ({ stepId, summary: "   ", bridge: null, exercises: [], skip: [] })) };
}

describe("ClaudeCoach through FallbackCoach", () => {
  test("uses Claude's guidance when the call succeeds, trimmed to limits", async () => {
    const { coach, calls } = coachWith(() => message(JSON.stringify(guidanceFor(steps.map((s) => s.id)))));
    const result = await coach.personalize(steps, context);

    assert.deepEqual(result.personalization, { source: "llm", model: "claude-opus-5-5", reason: null });
    const first = result.guidance[steps[0]!.id]!;
    assert.equal(first.source, "llm");
    assert.equal(first.summary, `Focus on ${steps[0]!.id}.`);
    assert.equal(first.exercises.length, 4);
    assert.equal(calls.length, 1);
  });

  test("sends structured-output config and server-side fallbacks, and no personal data", async () => {
    const { coach, calls } = coachWith(() => message(JSON.stringify(guidanceFor(steps.map((s) => s.id)))));
    await coach.personalize(steps, context);
    const body = calls[0]!;
    assert.equal(body.model, "claude-opus-5-5");
    assert.equal(body.fallbacks, "default");
    assert.ok((body.output_config as { format?: unknown }).format, "output_config.format is set");
    assert.doesNotMatch(JSON.stringify(body.messages), /"name"/);
  });

  test("fills steps Claude skipped with rule-based guidance, marked as rules", async () => {
    const { coach } = coachWith(() => message(JSON.stringify(guidanceFor([steps[0]!.id]))));
    const result = await coach.personalize(steps, context);
    assert.equal(result.personalization.source, "llm");
    assert.equal(result.guidance[steps[0]!.id]!.source, "llm");
    assert.equal(result.guidance[steps[1]!.id]!.source, "rules");
  });

  const failures: [string, Handler, string][] = [
    ["rate limit (429)", () => apiError(429, "rate_limit_error"), "rate_limited"],
    ["overload (529)", () => apiError(529, "overloaded_error"), "overloaded"],
    ["server error (500)", () => apiError(500, "api_error"), "overloaded"],
    ["bad key (401)", () => apiError(401, "authentication_error"), "no_credentials"],
    ["bad request (400)", () => apiError(400, "invalid_request_error"), "bad_request"],
    ["network failure", () => Promise.reject(new TypeError("fetch failed")), "network"],
    ["refusal", () => message("", "refusal"), "refusal"],
    ["truncated answer", () => message('{"steps": [', "max_tokens"), "truncated"],
    ["text that isn't JSON", () => message("Sure! Here is your plan."), "invalid_output"],
    ["JSON in the wrong shape", () => message(JSON.stringify({ advice: "learn things" })), "invalid_output"],
    ["guidance for unknown steps only", () => message(JSON.stringify(guidanceFor(["skill-999999"]))), "invalid_output"],
    ["guidance with no text in it", () => message(JSON.stringify(blankGuidanceFor(steps.map((s) => s.id)))), "invalid_output"],
  ];

  for (const [name, handler, reason] of failures) {
    test(`falls back to rules on ${name}`, async () => {
      const { coach } = coachWith(handler);
      const result = await coach.personalize(steps, context);
      assert.deepEqual(result.personalization, { source: "fallback", model: null, reason });
      assert.equal(Object.keys(result.guidance).length, steps.length, "every step still gets guidance");
      assert.ok(Object.values(result.guidance).every((g) => g.source === "rules"));
    });
  }

  test("falls back to rules on timeout", async () => {
    const hang: Handler = (_body, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    const { coach, calls } = coachWith(hang, 50);
    const result = await coach.personalize(steps, context);
    assert.equal(result.personalization.reason, "timeout");
    assert.equal(calls.length, 1, "no second attempt after a timeout");
  });

  test("a blank entry is filled by rules while usable entries stay Claude's", async () => {
    const [first, second] = [steps[0]!.id, steps[1]!.id];
    const answer = { steps: [...guidanceFor([first]).steps, ...blankGuidanceFor([second]).steps] };
    const { coach } = coachWith(() => message(JSON.stringify(answer)));
    const result = await coach.personalize(steps, context);
    assert.equal(result.guidance[first]!.source, "llm");
    assert.equal(result.guidance[second]!.source, "rules");
  });

  test("makes one attempt, so the fallback never waits longer than the timeout", async () => {
    const { coach, calls } = coachWith(() => apiError(529, "overloaded_error"));
    await coach.personalize(steps, context);
    assert.equal(calls.length, 1);
  });

  test("an empty path makes no API call", async () => {
    const { coach, calls } = coachWith(() => message("{}"));
    const result = await coach.personalize([], context);
    assert.deepEqual(result.guidance, {});
    assert.equal(calls.length, 0);
  });
});

test("missing credentials fall back before any request is sent", async () => {
  // The SDK throws this class when it finds no key, token or profile. Building a client
  // without credentials would depend on the machine, so the error is raised directly.
  const noCredentials = new Anthropic.CredentialsError("Could not resolve authentication method.");
  assert.equal(classifyLlmError(noCredentials), "no_credentials");

  const unauthenticated: Coach = {
    async personalize() {
      throw noCredentials;
    },
  };
  const result = await new FallbackCoach(unauthenticated).personalize(steps, context);
  assert.deepEqual(result.personalization, { source: "fallback", model: null, reason: "no_credentials" });
  assert.equal(Object.keys(result.guidance).length, steps.length);
});

test("LLM_MODE=off uses rules and says so", async () => {
  const result = await new FallbackCoach(null).personalize(steps, context);
  assert.deepEqual(result.personalization, { source: "fallback", model: null, reason: "llm_disabled" });
  const withTransfer = steps.find((s) => s.transfer)!;
  assert.equal(result.guidance[withTransfer.id]!.bridge, withTransfer.transfer!.reason);
});
