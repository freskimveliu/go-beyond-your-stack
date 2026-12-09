import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import type { FastifyInstance } from "fastify";
import type { Coach } from "../src/agent/coach.ts";
import { LlmFailure } from "../src/agent/failure.ts";
import { buildApp } from "../src/http/app.ts";
import { Store } from "../src/storage/store.ts";
import { graph, id, skills } from "./helpers.ts";

/** Stands in for Claude: writes recognizable guidance, so tests can tell it from the rule-based coach. */
const fakeLlmCoach: Coach = {
  async personalize(steps) {
    return {
      guidance: Object.fromEntries(
        steps.map((step) => [
          step.id,
          { summary: `LLM advice for ${step.skill}`, bridge: null, exercises: ["build it"], skip: [], source: "llm" as const },
        ]),
      ),
      personalization: { source: "llm", model: "fake-model", reason: null },
    };
  },
};

const failingLlmCoach: Coach = {
  async personalize() {
    throw new LlmFailure("rate_limited", "simulated");
  },
};

async function appWith(llmCoach: Coach | null): Promise<FastifyInstance> {
  return buildApp({ store: new Store(":memory:"), graph, llmCoach });
}

const phpDeveloper = {
  name: "Sample Developer",
  yearsExperience: 8,
  hoursPerWeek: 6,
  skills: skills({ PHP: 5, Laravel: 4, MySQL: 4, JavaScript: 3 }),
  goal: { kind: "role", roleId: "node-backend" },
};

describe("learning path API, end to end", () => {
  let app: FastifyInstance;
  let profileId: string;

  before(async () => {
    app = await appWith(fakeLlmCoach);
  });
  after(async () => {
    await app.close();
  });

  test("creates a skill profile", async () => {
    const response = await app.inject({ method: "POST", url: "/api/v1/profiles", payload: phpDeveloper });
    assert.equal(response.statusCode, 201);
    const profile = response.json();
    assert.equal(profile.goal.title, "Backend developer (Node.js)");
    assert.equal(profile.skills.length, 4);
    profileId = profile.id;
  });

  test("lists the gaps for the goal", async () => {
    const gaps = (await app.inject({ method: "GET", url: `/api/v1/profiles/${profileId}/gaps` })).json();
    assert.ok(gaps.gaps.some((g: { skill: string }) => g.skill === "Express.js"));
    assert.ok(gaps.met.some((m: { skill: string }) => m.skill === "JavaScript"));
  });

  test("removing and adding a gap skill changes the analysis", async () => {
    const patch = await app.inject({
      method: "PATCH",
      url: `/api/v1/profiles/${profileId}`,
      payload: { gapOverrides: { added: [{ skillId: id("Redis"), level: 2 }], removed: [id("Nest.js")] } },
    });
    assert.equal(patch.statusCode, 200);
    const gaps = (await app.inject({ method: "GET", url: `/api/v1/profiles/${profileId}/gaps` })).json();
    const names = gaps.gaps.map((g: { skill: string }) => g.skill);
    assert.ok(names.includes("Redis"));
    assert.ok(!names.includes("Nest.js"));
  });

  test("plans a personalized learning path", async () => {
    const response = await app.inject({ method: "POST", url: `/api/v1/profiles/${profileId}/path` });
    assert.equal(response.statusCode, 201);
    const { path, progress, change } = response.json();
    assert.equal(path.version, 1);
    assert.equal(change, null);
    assert.equal(path.personalization.source, "llm");
    assert.match(path.steps[0].guidance.summary, /^LLM advice/);
    assert.equal(progress.doneSteps, 0);
    assert.ok(progress.next);
  });

  test("completing the next step moves progress forward and raises the skill", async () => {
    const before = (await app.inject({ method: "GET", url: `/api/v1/profiles/${profileId}/progress` })).json();
    const nextStep = before.next;
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/profiles/${profileId}/path/steps/${nextStep.id}/complete`,
    });
    assert.equal(response.statusCode, 200);
    const result = response.json();
    assert.equal(result.completed.id, nextStep.id);
    assert.equal(result.progress.doneSteps, 1);
    assert.notEqual(result.progress.next?.id, nextStep.id);
    assert.equal(result.stale, false, "finishing a step doesn't make the path stale");

    const profile = (await app.inject({ method: "GET", url: `/api/v1/profiles/${profileId}` })).json();
    const skill = profile.skills.find((s: { skillId: number }) => s.skillId === nextStep.skillId);
    assert.equal(skill.level, nextStep.targetLevel);
  });

  test("changing the goal marks the path stale; re-planning explains the change and keeps progress", async () => {
    await app.inject({
      method: "PATCH",
      url: `/api/v1/profiles/${profileId}`,
      payload: { goal: { kind: "role", roleId: "fullstack-typescript" } },
    });
    const stale = (await app.inject({ method: "GET", url: `/api/v1/profiles/${profileId}/progress` })).json();
    assert.equal(stale.stale, true);

    const { path, change } = (await app.inject({ method: "POST", url: `/api/v1/profiles/${profileId}/path` })).json();
    assert.equal(path.version, 2);
    assert.ok(change.added.includes("React.js"));
    assert.ok(change.removed.includes("Express.js"));
    assert.equal(change.keptProgress.length, 1);
  });
});

describe("when the LLM fails", () => {
  test("the path is still planned, with rule-based guidance and the reason", async () => {
    const app = await appWith(failingLlmCoach);
    const profile = (await app.inject({ method: "POST", url: "/api/v1/profiles", payload: phpDeveloper })).json();
    const response = await app.inject({ method: "POST", url: `/api/v1/profiles/${profile.id}/path` });
    assert.equal(response.statusCode, 201);
    const { path } = response.json();
    assert.deepEqual(path.personalization, { source: "fallback", model: null, reason: "rate_limited" });
    assert.ok(path.steps.every((s: { guidance: { source: string } }) => s.guidance.source === "rules"));
    await app.close();
  });
});

describe("re-planning after finishing steps", () => {
  test("keeps the finished steps as done, so progress doesn't restart at 0%", async () => {
    const app = await appWith(null);
    const profile = (await app.inject({ method: "POST", url: "/api/v1/profiles", payload: phpDeveloper })).json();
    const base = `/api/v1/profiles/${profile.id}`;
    const v1 = (await app.inject({ method: "POST", url: `${base}/path` })).json();
    const first = v1.progress.next;
    const done = (await app.inject({ method: "POST", url: `${base}/path/steps/${first.id}/complete` })).json();

    const v2 = (await app.inject({ method: "POST", url: `${base}/path` })).json();
    assert.equal(v2.path.version, 2);
    assert.equal(v2.path.steps[0].id, first.id, "the finished step comes first");
    assert.equal(v2.progress.doneSteps, 1);
    assert.equal(v2.progress.percent, done.progress.percent);
    assert.equal(v2.path.totalHours, v1.path.totalHours);
    assert.deepEqual(v2.change.added, []);
    assert.deepEqual(v2.change.keptProgress, [first.skill]);
    assert.equal(v2.stale, false);
    await app.close();
  });

  test("drops a finished step the new goal doesn't need", async () => {
    const app = await appWith(null);
    const profile = (await app.inject({ method: "POST", url: "/api/v1/profiles", payload: phpDeveloper })).json();
    const base = `/api/v1/profiles/${profile.id}`;
    const v1 = (await app.inject({ method: "POST", url: `${base}/path` })).json();
    const express = v1.path.steps.find((step: { skill: string }) => step.skill === "Express.js");
    const unlocked = v1.progress.steps.filter((s: { status: string }) => s.status !== "blocked").map((s: { stepId: string }) => s.stepId);
    for (const stepId of unlocked) await app.inject({ method: "POST", url: `${base}/path/steps/${stepId}/complete` });
    await app.inject({ method: "POST", url: `${base}/path/steps/${express.id}/complete` });

    await app.inject({ method: "PATCH", url: base, payload: { goal: { kind: "role", roleId: "frontend-react" } } });
    const v2 = (await app.inject({ method: "POST", url: `${base}/path` })).json();
    assert.ok(!v2.path.steps.some((step: { skill: string }) => step.skill === "Express.js"));
    assert.ok(v2.change.keptProgress.includes("Express.js"), "the work still counts on the profile");
    await app.close();
  });
});

describe("completing steps", () => {
  test("a step that waits for a prerequisite is refused, and nothing is recorded", async () => {
    const app = await appWith(null);
    const profile = (await app.inject({ method: "POST", url: "/api/v1/profiles", payload: phpDeveloper })).json();
    const base = `/api/v1/profiles/${profile.id}`;
    const { progress } = (await app.inject({ method: "POST", url: `${base}/path` })).json();
    const blocked = progress.steps.find((step: { status: string }) => step.status === "blocked");

    const response = await app.inject({ method: "POST", url: `${base}/path/steps/${blocked.stepId}/complete` });
    assert.equal(response.statusCode, 422);
    assert.equal(response.json().error, "step_blocked");
    assert.equal((await app.inject({ method: "GET", url: `${base}/progress` })).json().doneSteps, 0);
    await app.close();
  });
});

describe("a developer who already meets the goal", () => {
  test("gets an empty path, and the coach isn't asked", async () => {
    let asked = 0;
    const countingCoach: Coach = {
      async personalize(steps, context) {
        asked += 1;
        return fakeLlmCoach.personalize(steps, context);
      },
    };
    const app = await appWith(countingCoach);
    const expert = { ...phpDeveloper, skills: skills({ PHP: 5 }), goal: { kind: "project", title: "More PHP", targets: skills({ PHP: 3 }) } };
    const profile = (await app.inject({ method: "POST", url: "/api/v1/profiles", payload: expert })).json();

    const { path, progress } = (await app.inject({ method: "POST", url: `/api/v1/profiles/${profile.id}/path` })).json();
    assert.deepEqual(path.steps, []);
    assert.deepEqual(path.personalization, { source: "none", model: null, reason: null });
    assert.equal(progress.percent, 100);
    assert.equal(asked, 0);
    await app.close();
  });
});

describe("deleting a profile", () => {
  test("removes it with its path and progress", async () => {
    const app = await appWith(null);
    const profile = (await app.inject({ method: "POST", url: "/api/v1/profiles", payload: phpDeveloper })).json();
    const base = `/api/v1/profiles/${profile.id}`;
    const { path } = (await app.inject({ method: "POST", url: `${base}/path` })).json();
    await app.inject({ method: "POST", url: `${base}/path/steps/${path.steps[0].id}/complete` });

    const deleted = await app.inject({ method: "DELETE", url: base });
    assert.equal(deleted.statusCode, 204);
    assert.equal(deleted.body, "");

    assert.equal((await app.inject({ method: "GET", url: base })).statusCode, 404);
    assert.equal((await app.inject({ method: "GET", url: `${base}/path` })).statusCode, 404);
    assert.deepEqual((await app.inject({ method: "GET", url: "/api/v1/profiles" })).json(), []);
    assert.equal((await app.inject({ method: "DELETE", url: base })).statusCode, 404, "it is already gone");
    await app.close();
  });
});

describe("gap edits", () => {
  const overrides = () => ({ added: [{ skillId: id("Redis"), level: 2 }], removed: [id("Nest.js")] });

  async function withOverrides() {
    const app = await appWith(null);
    const profile = (await app.inject({ method: "POST", url: "/api/v1/profiles", payload: phpDeveloper })).json();
    const base = `/api/v1/profiles/${profile.id}`;
    await app.inject({ method: "PATCH", url: base, payload: { gapOverrides: overrides() } });
    return { app, base };
  }

  test("sending one list keeps the other", async () => {
    const { app, base } = await withOverrides();
    const patched = await app.inject({ method: "PATCH", url: base, payload: { gapOverrides: { removed: [] } } });
    assert.deepEqual(patched.json().gapOverrides, { added: overrides().added, removed: [] });
    await app.close();
  });

  test("survive a save that keeps the goal, and are dropped when the goal changes", async () => {
    const { app, base } = await withOverrides();
    const sameGoal = await app.inject({ method: "PATCH", url: base, payload: { name: "Renamed", goal: phpDeveloper.goal } });
    assert.deepEqual(sameGoal.json().gapOverrides, overrides());

    const newGoal = await app.inject({ method: "PATCH", url: base, payload: { goal: { kind: "stack", skillId: id("Nest.js") } } });
    assert.deepEqual(newGoal.json().gapOverrides, { added: [], removed: [] });
    const gaps = (await app.inject({ method: "GET", url: `${base}/gaps` })).json();
    assert.ok(gaps.gaps.some((g: { skill: string }) => g.skill === "Nest.js"), "the goal's own skill is a gap again");
    await app.close();
  });
});

describe("when the developer edits their skills after making progress", () => {
  const typescript = () => `skill-${id("TypeScript")}`;

  async function withTypeScriptDone() {
    const app = await appWith(null);
    const payload = { ...phpDeveloper, goal: { kind: "stack", skillId: id("TypeScript") } };
    const profile = (await app.inject({ method: "POST", url: "/api/v1/profiles", payload })).json();
    const base = `/api/v1/profiles/${profile.id}`;
    await app.inject({ method: "POST", url: `${base}/path` });
    await app.inject({ method: "POST", url: `${base}/path/steps/${typescript()}/complete` });
    return { app, base };
  }

  test("lowering a finished skill reopens its step, and the path is not stuck stale", async () => {
    const { app, base } = await withTypeScriptDone();
    const before = (await app.inject({ method: "GET", url: `${base}/path` })).json();
    assert.equal(before.progress.doneSteps, 1);

    // The developer saves their skills without TypeScript: "I marked that done by mistake".
    await app.inject({ method: "PATCH", url: base, payload: { skills: phpDeveloper.skills } });
    const reopened = (await app.inject({ method: "GET", url: `${base}/path` })).json();
    assert.equal(reopened.progress.doneSteps, 0);
    assert.equal(reopened.progress.next.id, typescript());
    assert.equal(reopened.stale, false);

    await app.inject({ method: "POST", url: `${base}/path` });
    const replanned = (await app.inject({ method: "GET", url: `${base}/path` })).json();
    assert.equal(replanned.stale, false, "a re-plan clears the flag");
    assert.equal(replanned.progress.doneSteps, 0);
    await app.close();
  });

  test("saving skills at or above a finished level keeps the completion", async () => {
    const { app, base } = await withTypeScriptDone();
    const kept = [...phpDeveloper.skills, { skillId: id("TypeScript"), level: 5 }];
    await app.inject({ method: "PATCH", url: base, payload: { skills: kept } });
    const view = (await app.inject({ method: "GET", url: `${base}/path` })).json();
    assert.equal(view.progress.doneSteps, 1);
    await app.close();
  });

  test("a new starting level for a remaining step marks the path stale", async () => {
    const { app, base } = await withTypeScriptDone();
    const profile = (await app.inject({ method: "GET", url: base })).json();
    const withSomeNode = [...profile.skills, { skillId: id("Node.js"), level: 1 }];
    await app.inject({ method: "PATCH", url: base, payload: { skills: withSomeNode } });
    const view = (await app.inject({ method: "GET", url: `${base}/path` })).json();
    assert.equal(view.stale, true, "Node.js now starts at level 1, so the hours would differ");
    await app.close();
  });
});

describe("input errors", () => {
  test("rejects invalid bodies, unknown skills, unknown profiles and foreign steps", async () => {
    const app = await appWith(null);
    const invalid = await app.inject({ method: "POST", url: "/api/v1/profiles", payload: { name: "" } });
    assert.equal(invalid.statusCode, 400);

    const unknownSkill = await app.inject({
      method: "POST",
      url: "/api/v1/profiles",
      payload: { ...phpDeveloper, skills: [{ skillId: 999_999, level: 3 }] },
    });
    assert.equal(unknownSkill.statusCode, 422);
    assert.equal(unknownSkill.json().error, "unknown_skill");

    const missing = await app.inject({ method: "GET", url: `/api/v1/profiles/${crypto.randomUUID()}` });
    assert.equal(missing.statusCode, 404);

    const profile = (await app.inject({ method: "POST", url: "/api/v1/profiles", payload: phpDeveloper })).json();
    await app.inject({ method: "POST", url: `/api/v1/profiles/${profile.id}/path` });
    const foreignStep = await app.inject({
      method: "POST",
      url: `/api/v1/profiles/${profile.id}/path/steps/skill-${id("Kubernetes")}/complete`,
    });
    assert.equal(foreignStep.statusCode, 422);
    await app.close();
  });

  test("malformed, empty and oversized JSON bodies are client errors, not 500s", async () => {
    const app = await appWith(null);
    const headers = { "content-type": "application/json" };

    const malformed = await app.inject({ method: "POST", url: "/api/v1/profiles", headers, payload: "{bad json" });
    assert.equal(malformed.statusCode, 400);
    assert.equal(malformed.json().error, "invalid_request");

    const empty = await app.inject({ method: "POST", url: "/api/v1/profiles", headers });
    assert.equal(empty.statusCode, 400);

    const oversized = await app.inject({
      method: "POST",
      url: "/api/v1/profiles",
      headers,
      payload: JSON.stringify({ name: "x".repeat(1_100_000) }),
    });
    assert.equal(oversized.statusCode, 413);
    assert.equal(oversized.json().error, "payload_too_large");
    await app.close();
  });

  test("a skill listed twice keeps its highest level", async () => {
    const app = await appWith(null);
    const twice = [
      { skillId: id("PHP"), level: 5 },
      { skillId: id("PHP"), level: 1 },
    ];
    const response = await app.inject({ method: "POST", url: "/api/v1/profiles", payload: { ...phpDeveloper, skills: twice } });
    assert.deepEqual(response.json().skills, [{ skillId: id("PHP"), level: 5 }]);
    await app.close();
  });

  test("unknown and unversioned routes answer 404 in the API's own error shape", async () => {
    const app = await appWith(null);
    for (const url of ["/api/v1/nope", "/api/profiles"]) {
      const response = await app.inject({ method: "GET", url });
      assert.equal(response.statusCode, 404);
      assert.equal(response.json().error, "not_found");
    }
    await app.close();
  });

  test("health check", async () => {
    const app = await appWith(null);
    assert.deepEqual((await app.inject({ method: "GET", url: "/health" })).json(), { status: "ok" });
    await app.close();
  });
});
