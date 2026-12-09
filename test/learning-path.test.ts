import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { analyzeGaps } from "../src/domain/gap-analysis.ts";
import { resolveGoal } from "../src/domain/goals.ts";
import { activitiesFor, planPath, stepIdFor, weeksFor } from "../src/domain/learning-path.ts";
import { graph, id, skills } from "./helpers.ts";

const noOverrides = { added: [], removed: [] };

function plan(known: Parameters<typeof skills>[0], roleId: string, hoursPerWeek = 5) {
  const goal = resolveGoal({ kind: "role", roleId }, graph);
  return planPath(analyzeGaps({ skills: skills(known), goal, gapOverrides: noOverrides }, graph), graph, hoursPerWeek);
}

describe("planPath", () => {
  test("every step comes after its prerequisites", () => {
    const path = plan({ PHP: 4 }, "fullstack-typescript");
    const position = new Map(path.steps.map((step, index) => [step.id, index]));
    for (const [index, step] of path.steps.entries()) {
      for (const prerequisite of step.prerequisites) {
        assert.ok(position.get(prerequisite)! < index, `${prerequisite} should come before ${step.id}`);
      }
    }
  });

  test("Node.js comes before Next.js, and React.js before Next.js", () => {
    const path = plan({ PHP: 4 }, "fullstack-typescript");
    const order = path.steps.map((step) => step.skill);
    assert.ok(order.indexOf("Node.js") < order.indexOf("Next.js"));
    assert.ok(order.indexOf("React.js") < order.indexOf("Next.js"));
    const nextJs = path.steps.find((step) => step.skill === "Next.js")!;
    assert.deepEqual(
      new Set(nextJs.prerequisites),
      new Set([stepIdFor(id("Node.js")), stepIdFor(id("React.js"))]),
    );
  });

  test("a prerequisite the developer already has is not a step dependency", () => {
    const path = plan({ JavaScript: 4 }, "node-backend");
    const nodeJs = path.steps.find((step) => step.skill === "Node.js")!;
    assert.deepEqual(nodeJs.prerequisites, []);
  });

  test("ready steps keep the goal's order", () => {
    const path = plan({ JavaScript: 5, TypeScript: 5 }, "node-backend");
    assert.equal(path.steps[0]!.skill, "Node.js");
  });

  test("totals and weeks follow the developer's weekly hours", () => {
    const path = plan({ PHP: 4 }, "node-backend", 4);
    assert.equal(path.totalHours, path.steps.reduce((sum, step) => sum + step.estimatedHours, 0));
    assert.equal(path.estimatedWeeks, Math.ceil(path.totalHours / 4));
  });

  test("nothing to learn gives an empty path", () => {
    const path = plan(
      { "Python": 5, "FastAPI": 5, "Django": 5, "REST API": 5, "PostgreSQL": 5, "Redis": 5, "Docker": 5, "Git": 5 },
      "python-backend",
    );
    assert.deepEqual(path.steps, []);
    assert.equal(path.estimatedWeeks, 0);
  });
});

test("activities cover each level climbed", () => {
  assert.equal(activitiesFor("Go", 0, 3).length, 3);
  assert.equal(activitiesFor("Go", 2, 4).length, 2);
  assert.match(activitiesFor("Go", 2, 4)[0]!, /small project/);
});

test("weeksFor rounds up", () => {
  assert.equal(weeksFor(11, 5), 3);
  assert.equal(weeksFor(0, 5), 0);
});
