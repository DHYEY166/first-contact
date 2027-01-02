import { test } from "node:test";
import assert from "node:assert/strict";
import { assignHalves } from "../lib/halves.mjs";

const TYPES = ["setup", "everyday", "config", "errors", "limits", "trap"];
const q = (type, n) => ({ type, question: `${type} ${n}` });
const full = () => TYPES.flatMap((t) => [q(t, 1), q(t, 2)]);
/** A repeatable "random" sequence. */
const seeded = (...vals) => {
  let i = 0;
  return () => vals[i++ % vals.length];
};
const halvesOf = (out, type) => out.filter((x) => x.item.type === type).map((x) => x.half);

test("when every type has 2 questions each type gets one lesson and one hidden, decided by the coin flip", () => {
  const out = assignHalves(full(), TYPES, seeded(0.1, 0.9));
  for (const t of TYPES) assert.deepEqual(halvesOf(out, t).sort(), ["hidden", "lesson"]);
  assert.deepEqual(halvesOf(out, "setup"), ["lesson", "hidden"]); // rand 0.1 < 0.5: first is lesson
  assert.deepEqual(halvesOf(out, "everyday"), ["hidden", "lesson"]); // rand 0.9: first is hidden
  assert.equal(out.filter((x) => x.half === "lesson").length, 6);
});

test("one type with 3 and another with 1 still gives 6 lesson and 6 hidden, and a pair keeps one of each", () => {
  const qs = [...TYPES.filter((t) => t !== "limits" && t !== "setup").flatMap((t) => [q(t, 1), q(t, 2)]), q("setup", 1), q("setup", 2), q("setup", 3), q("limits", 1)];
  for (const r of [seeded(0.1), seeded(0.9), seeded(0.1, 0.9, 0.4)]) {
    const out = assignHalves(qs, TYPES, r);
    assert.equal(out.length, 12);
    assert.equal(out.filter((x) => x.half === "lesson").length, 6);
    assert.equal(out.filter((x) => x.half === "hidden").length, 6);
    for (const t of ["everyday", "config", "errors", "trap"]) assert.deepEqual(halvesOf(out, t).sort(), ["hidden", "lesson"]);
    // the first two of the type with 3 are a lesson/hidden pair; the third is the leftover
    assert.deepEqual(halvesOf(out, "setup").slice(0, 2).sort(), ["hidden", "lesson"]);
    assert.equal(halvesOf(out, "limits").length, 1);
  }
});

test("a type with no questions is skipped and the set stays 6 and 6", () => {
  const rest = TYPES.filter((t) => t !== "setup");
  const qs = [...rest.flatMap((t) => [q(t, 1), q(t, 2)]), q("everyday", 3), q("config", 3)]; // setup has 0; two backfilled thirds
  assert.equal(qs.length, 12);
  const out = assignHalves(qs, TYPES);
  assert.equal(out.filter((x) => x.half === "lesson").length, 6);
  assert.equal(out.filter((x) => x.half === "hidden").length, 6);
  assert.equal(halvesOf(out, "setup").length, 0);
  for (const t of ["errors", "limits", "trap"]) assert.deepEqual(halvesOf(out, t).sort(), ["hidden", "lesson"]);
});

test("the output order is grouped by type in the given type order", () => {
  const shuffled = full().reverse();
  const out = assignHalves(shuffled, TYPES);
  assert.deepEqual([...new Set(out.map((x) => x.item.type))], TYPES);
});
