import { test } from "node:test";
import assert from "node:assert/strict";
import { GENERATE_SYSTEM, GRADE_SYSTEM, VERIFY_SYSTEM } from "../lib/prompts.mjs";
import { leakCheck } from "../lib/leak-check.mjs";

test("generator only allows key facts the question directly asks for", () => {
  assert.match(GENERATE_SYSTEM, /must be something the question directly asks for/);
  assert.match(GENERATE_SYSTEM, /other install methods, related endpoints/);
});

test("generator allows a single key fact for a single-answer question", () => {
  assert.match(GENERATE_SYSTEM, /1 to 4 short strings/);
  assert.match(GENERATE_SYSTEM, /single answer .* gets exactly one key fact/);
  assert.match(GENERATE_SYSTEM, /Never pad/);
  assert.doesNotMatch(GENERATE_SYSTEM, /2 to 4/);
});

test("Supabase stop case: generator, verifier and grader all treat the reset fact as unasked", () => {
  for (const p of [GENERATE_SYSTEM, VERIFY_SYSTEM, GRADE_SYSTEM]) assert.match(p, /does not reset your local database|does not reset the database/);
  assert.match(VERIFY_SYSTEM, /unaskedFacts/);
});

test("verifier rejects unasked facts, not only misplaced ones", () => {
  assert.match(VERIFY_SYSTEM, /would not be needed to answer exactly what was asked/);
  assert.match(VERIFY_SYSTEM, /Do not judge wording/);
});

test("grader ignores unasked facts but stays strict on asked ones", () => {
  assert.match(GRADE_SYSTEM, /does not ask about is out of scope/);
  assert.match(GRADE_SYSTEM, /For every key fact the question does ask for, be strict/);
  assert.match(GRADE_SYSTEM, /PASS only if every in-scope key fact is stated/);
  assert.match(GRADE_SYSTEM, /contradicts/);
});

test("leak check still flags a hidden fact copied into a lesson", () => {
  const [hit, miss] = leakCheck("Python 3.10 or newer is required.", ["Python 3.10 or newer is required", "Uses a limits_url endpoint"]);
  assert.equal(hit.leaked, true);
  assert.equal(miss.leaked, false);
});
