import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CONCEPT_FAMILIES,
  EXTRA_PREREQUISITES,
  ROLES,
  STACK_COMPANIONS,
} from "../src/domain/catalog.ts";
import { graph } from "./helpers.ts";

test("the skill graph loads every record from the starter kit", () => {
  assert.equal(graph.size, 100);
  assert.deepEqual(
    graph.ancestors(graph.requireByName("Next.js").id).map((s) => s.name),
    ["Node.js", "JavaScript"],
  );
});

test("every skill name in the catalog exists in the skill graph", () => {
  const names = new Set<string>([
    ...ROLES.flatMap((role) => role.skills.map(([name]) => name)),
    ...Object.keys(STACK_COMPANIONS),
    ...Object.values(STACK_COMPANIONS).flatMap((list) => list.map(([name]) => name)),
    ...CONCEPT_FAMILIES.flatMap((family) => family.members),
    ...Object.keys(EXTRA_PREREQUISITES),
    ...Object.values(EXTRA_PREREQUISITES).flat(),
  ]);
  const missing = [...names].filter((name) => !graph.findByName(name));
  assert.deepEqual(missing, []);
});

test("role ids are unique", () => {
  const ids = ROLES.map((role) => role.id);
  assert.equal(new Set(ids).size, ids.length);
});
