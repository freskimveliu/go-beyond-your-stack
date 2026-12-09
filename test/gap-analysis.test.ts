import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { analyzeGaps, findTransfer, knownLevels } from "../src/domain/gap-analysis.ts";
import { UnknownRoleError } from "../src/domain/errors.ts";
import { resolveGoal } from "../src/domain/goals.ts";
import { estimateHours } from "../src/domain/levels.ts";
import { skillLevels } from "../src/domain/profile.ts";
import { graph, id, skills } from "./helpers.ts";

const phpDeveloper = skills({ PHP: 5, Laravel: 4, MySQL: 4, JavaScript: 3, "Vue.js": 3, Git: 4, Docker: 2 });
const noOverrides = { added: [], removed: [] };

describe("resolveGoal", () => {
  test("a role becomes its template's target skills", () => {
    const goal = resolveGoal({ kind: "role", roleId: "node-backend" }, graph);
    assert.equal(goal.title, "Backend developer (Node.js)");
    assert.deepEqual(goal.targets[0], { skillId: id("JavaScript"), level: 3 });
  });

  test("a stack includes its ancestors first, then companions", () => {
    const goal = resolveGoal({ kind: "stack", skillId: id("Nest.js") }, graph);
    assert.deepEqual(
      goal.targets.map((t) => graph.require(t.skillId).name),
      ["JavaScript", "Node.js", "Nest.js", "TypeScript", "PostgreSQL", "Jest"],
    );
  });

  test("a project keeps the highest level asked for a repeated skill", () => {
    const goal = resolveGoal(
      {
        kind: "project",
        title: "Invoice API",
        targets: [
          { skillId: id("Node.js"), level: 2 },
          { skillId: id("Node.js"), level: 4 },
        ],
      },
      graph,
    );
    assert.deepEqual(goal.targets, [{ skillId: id("Node.js"), level: 4 }]);
  });

  test("an unknown role is rejected", () => {
    assert.throws(() => resolveGoal({ kind: "role", roleId: "astronaut" }, graph), UnknownRoleError);
  });
});

describe("analyzeGaps", () => {
  const goal = resolveGoal({ kind: "role", roleId: "node-backend" }, graph);

  test("skills already at the target level count as met, not as gaps", () => {
    const analysis = analyzeGaps({ skills: phpDeveloper, goal, gapOverrides: noOverrides }, graph);
    assert.ok(analysis.met.some((m) => m.skill === "JavaScript"));
    assert.ok(analysis.met.some((m) => m.skill === "Git"));
    assert.ok(!analysis.gaps.some((g) => g.skill === "JavaScript"));
  });

  test("a partly known skill is priced from the current level", () => {
    const analysis = analyzeGaps({ skills: phpDeveloper, goal, gapOverrides: noOverrides }, graph);
    const docker = analysis.gaps.find((g) => g.skill === "Docker");
    assert.equal(docker, undefined, "Docker 2 meets the role's Docker 2");

    const withHigherDocker = analyzeGaps(
      { skills: phpDeveloper, goal, gapOverrides: { added: [{ skillId: id("Docker"), level: 4 }], removed: [] } },
      graph,
    );
    const gap = withHigherDocker.gaps.find((g) => g.skill === "Docker");
    assert.equal(gap?.currentLevel, 2);
    assert.equal(gap?.estimatedHours, estimateHours(2, 4));
  });

  test("Laravel experience makes Express.js cheaper and says why", () => {
    const analysis = analyzeGaps({ skills: phpDeveloper, goal, gapOverrides: noOverrides }, graph);
    const express = analysis.gaps.find((g) => g.skill === "Express.js");
    assert.ok(express?.transfer);
    assert.equal(express.transfer.fromSkill, "Laravel");
    assert.match(express.transfer.reason, /routing, middleware/);
    assert.ok(express.estimatedHours < estimateHours(0, 3));
  });

  test("MySQL experience transfers to PostgreSQL", () => {
    const transfer = findTransfer(id("PostgreSQL"), skillLevels({ skills: phpDeveloper }), graph);
    assert.equal(transfer?.fromSkill, "MySQL");
    assert.equal(transfer?.credit, 0.4);
  });

  test("a known ancestor transfers to its descendants", () => {
    const transfer = findTransfer(id("TypeScript"), skillLevels({ skills: phpDeveloper }), graph);
    assert.equal(transfer?.fromSkill, "JavaScript");
    assert.equal(transfer?.credit, 0.3);
  });

  test("no related knowledge means no transfer", () => {
    assert.equal(findTransfer(id("Kubernetes"), new Map(), graph), null);
  });

  test("manual overrides add and remove gaps", () => {
    const analysis = analyzeGaps(
      {
        skills: phpDeveloper,
        goal,
        gapOverrides: { added: [{ skillId: id("Redis"), level: 2 }], removed: [id("Nest.js")] },
      },
      graph,
    );
    assert.equal(analysis.gaps.find((g) => g.skill === "Redis")?.origin, "added");
    assert.ok(!analysis.gaps.some((g) => g.skill === "Nest.js"));
    assert.deepEqual(analysis.removed, [{ skillId: id("Nest.js"), skill: "Nest.js" }]);
  });

  test("total hours is the sum of the gaps", () => {
    const analysis = analyzeGaps({ skills: phpDeveloper, goal, gapOverrides: noOverrides }, graph);
    assert.equal(
      analysis.totalHours,
      analysis.gaps.reduce((sum, g) => sum + g.estimatedHours, 0),
    );
  });
});

describe("what a known skill implies", () => {
  test("knowing MySQL covers SQL, so a PostgreSQL stack goal has no SQL gap", () => {
    const goal = resolveGoal({ kind: "stack", skillId: id("PostgreSQL") }, graph);
    const analysis = analyzeGaps({ skills: skills({ MySQL: 4 }), goal, gapOverrides: noOverrides }, graph);
    assert.deepEqual(analysis.gaps.map((g) => g.skill), ["PostgreSQL"]);
    assert.deepEqual(analysis.met, [{ skillId: id("SQL"), skill: "SQL", currentLevel: 4, targetLevel: 3 }]);
  });

  test("knowing a framework covers its language, and the language still transfers", () => {
    const goal = resolveGoal({ kind: "role", roleId: "node-backend" }, graph);
    const analysis = analyzeGaps({ skills: skills({ "React.js": 4 }), goal, gapOverrides: noOverrides }, graph);
    assert.ok(analysis.met.some((m) => m.skill === "JavaScript"));
    assert.equal(analysis.gaps.find((g) => g.skill === "TypeScript")?.transfer?.fromSkill, "JavaScript");
  });

  test("a level the developer stated is not raised by what a child implies", () => {
    const levels = knownLevels({ skills: skills({ JavaScript: 2, "React.js": 4 }) }, graph);
    assert.equal(levels.get(id("JavaScript")), 2);
  });

  test("someone who knows nothing under a parent still gets the parent as a gap", () => {
    const goal = resolveGoal({ kind: "stack", skillId: id("PostgreSQL") }, graph);
    const analysis = analyzeGaps({ skills: skills({ PHP: 5 }), goal, gapOverrides: noOverrides }, graph);
    assert.deepEqual(analysis.gaps.map((g) => g.skill), ["SQL", "PostgreSQL"]);
  });
});

describe("estimateHours", () => {
  test("adds the hours of each level climbed and applies the credit", () => {
    assert.equal(estimateHours(0, 3), 3 + 8 + 15);
    assert.equal(estimateHours(2, 3), 15);
    assert.equal(estimateHours(0, 3, 0.5), 13);
    assert.equal(estimateHours(3, 3), 0);
  });
});
