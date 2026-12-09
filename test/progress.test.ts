import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { StepBlockedError, UnknownStepError } from "../src/domain/errors.ts";
import { analyzeGaps } from "../src/domain/gap-analysis.ts";
import { resolveGoal, type GoalInput } from "../src/domain/goals.ts";
import { planPath, stepIdFor, type LearningPath } from "../src/domain/learning-path.ts";
import { raiseSkill, type SkillLevel } from "../src/domain/profile.ts";
import { completeStep, diffPaths, progressReport, type Completion } from "../src/domain/progress.ts";
import { graph, id, skills } from "./helpers.ts";

function pathFor(known: SkillLevel[], goalInput: GoalInput, version = 1): LearningPath {
  const goal = resolveGoal(goalInput, graph);
  const planned = planPath(analyzeGaps({ skills: known, goal, gapOverrides: { added: [], removed: [] } }, graph), graph, 5);
  return {
    id: `path-${version}`,
    profileId: "profile-1",
    version,
    goal: { kind: goal.kind, title: goal.title },
    hoursPerWeek: 5,
    ...planned,
    personalization: { source: "fallback", model: null, reason: "llm_disabled" },
    createdAt: new Date(0).toISOString(),
  };
}

const known = skills({ PHP: 5, Laravel: 4, MySQL: 4 });
const fullstack: GoalInput = { kind: "role", roleId: "fullstack-typescript" };

describe("progressReport", () => {
  test("a fresh path has one next step and blocks steps with unmet prerequisites", () => {
    const report = progressReport(pathFor(known, fullstack), []);
    assert.equal(report.doneSteps, 0);
    assert.equal(report.percent, 0);
    assert.equal(report.steps.filter((s) => s.status === "next").length, 1);
    const nextJs = report.steps.find((s) => s.skill === "Next.js")!;
    assert.equal(nextJs.status, "blocked");
    assert.ok(nextJs.waitingFor.includes("React.js"));
  });

  test("finishing a step unblocks what depends on it and moves 'next'", () => {
    const path = pathFor(known, fullstack);
    const first = progressReport(path, []).next!;
    const { completion } = completeStep(path, first.id, [], new Date("2026-12-10T10:00:00Z"));
    const report = progressReport(path, [completion]);

    assert.equal(report.doneSteps, 1);
    assert.equal(report.steps.find((s) => s.stepId === first.id)!.status, "done");
    assert.notEqual(report.next?.id, first.id);
    assert.equal(report.remainingHours, path.totalHours - first.estimatedHours);
    assert.match(report.summary, /^1 of \d+ steps done/);
  });

  test("a completion below the step's target level doesn't count", () => {
    const path = pathFor(known, fullstack);
    const typescript = path.steps.find((s) => s.skill === "TypeScript")!;
    const tooLow: Completion = { skillId: typescript.skillId, level: 1, completedAt: "2026-12-10T10:00:00Z" };
    assert.equal(progressReport(path, [tooLow]).doneSteps, 0);
  });

  test("all steps done reports completion", () => {
    const path = pathFor(known, { kind: "stack", skillId: id("TypeScript") });
    // The path is in prerequisite order, so finishing it top to bottom never hits a blocked step.
    const completions: Completion[] = [];
    for (const step of path.steps) completions.push(completeStep(path, step.id, completions).completion);
    const report = progressReport(path, completions);
    assert.equal(report.percent, 100);
    assert.equal(report.next, null);
    assert.match(report.summary, /^Path complete/);
  });

  test("completing a step that isn't in the path is rejected", () => {
    assert.throws(() => completeStep(pathFor(known, fullstack), stepIdFor(id("Kubernetes")), []), UnknownStepError);
  });

  test("a step can't be completed while it waits for a prerequisite", () => {
    const path = pathFor(known, fullstack);
    const nextJs = path.steps.find((s) => s.skill === "Next.js")!;
    assert.throws(() => completeStep(path, nextJs.id, []), (error) => {
      assert.ok(error instanceof StepBlockedError);
      assert.match(error.message, /Next\.js can't be finished before .*React\.js/);
      return true;
    });
  });
});

describe("diffPaths: what happens when the path changes", () => {
  test("switching goal keeps finished work and reports added and dropped steps", () => {
    const v1 = pathFor(known, fullstack, 1);
    const typescript = v1.steps.find((s) => s.skill === "TypeScript")!;
    const { completion } = completeStep(v1, typescript.id, []);

    // Finishing a step raises the profile's skill, which is what the re-plan sees.
    const updated = raiseSkill(known, completion.skillId, completion.level);
    const v2 = pathFor(updated, { kind: "role", roleId: "node-backend" }, 2);
    const change = diffPaths(v1, v2, [completion]);

    assert.ok(change.added.includes("Express.js"));
    assert.ok(change.removed.includes("Next.js"));
    assert.ok(change.keptProgress.includes("TypeScript"));
    assert.ok(!change.removed.includes("TypeScript"), "finished work is kept, not dropped");
    assert.match(change.summary, /kept your finished work on TypeScript/);
  });

  test("a higher target for the same skill shows up as retargeted", () => {
    const v1 = pathFor(known, { kind: "stack", skillId: id("Node.js") }, 1);
    const v2 = pathFor(known, { kind: "role", roleId: "node-backend" }, 2);
    const change = diffPaths(v1, v2, []);
    assert.deepEqual(change.retargeted.find((r) => r.skill === "Node.js"), { skill: "Node.js", fromLevel: 3, toLevel: 4 });
  });
});
