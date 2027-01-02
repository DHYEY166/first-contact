import { test } from "node:test";
import assert from "node:assert/strict";
import { GenerateSchema, RawQuestionSchema, VerifySchema } from "../lib/tests-schemas.ts";
import { GENERATE_SYSTEM, VERIFY_SYSTEM } from "../lib/prompts.mjs";

const question = { type: "setup", question: "What command stops the zorb daemon?", keyFacts: ["zorb stop"], evidence: [] };
const result = { i: 0, aligned: true, evidenceSupport: [], why: "fits" };

test("a generated question must include evidence, and an empty array is accepted", () => {
  assert.equal(RawQuestionSchema.safeParse(question).success, true);
  const { evidence, ...without } = question;
  assert.equal(RawQuestionSchema.safeParse(without).success, false);
  assert.equal(GenerateSchema.safeParse({ questions: [without] }).success, false);
  assert.equal(GenerateSchema.safeParse({ questions: [question] }).success, true);
  const filled = { ...question, evidence: [{ fact: 1, quote: "Run zorb stop to stop the daemon." }] };
  assert.equal(RawQuestionSchema.safeParse(filled).success, true);
});

test("a verifier result must include evidenceSupport, and an empty array is accepted", () => {
  assert.equal(VerifySchema.safeParse({ results: [result] }).success, true);
  const { evidenceSupport, ...without } = result;
  assert.equal(VerifySchema.safeParse({ results: [without] }).success, false);
  assert.equal(VerifySchema.safeParse({ results: [{ ...result, evidenceSupport: [{ fact: 1, supported: true }] }] }).success, true);
});

test("keyFacts comes before evidence in the question schema, so facts are written first", () => {
  const keys = Object.keys(RawQuestionSchema.shape);
  assert.ok(keys.indexOf("keyFacts") >= 0 && keys.indexOf("keyFacts") < keys.indexOf("evidence"), keys.join(","));
});

test("the prompts ask for empty arrays instead of leaving the fields out", () => {
  assert.match(GENERATE_SYSTEM, /return an empty evidence array/);
  assert.match(GENERATE_SYSTEM, /Always include the evidence field/);
  assert.match(VERIFY_SYSTEM, /return an empty evidenceSupport array/);
  assert.doesNotMatch(GENERATE_SYSTEM, /leave it out of evidence/);
  assert.match(VERIFY_SYSTEM, /unaskedFacts/); // existing rules stay
});

test("evidence names its fact by number, and a non-integer number still parses so the server can drop it", () => {
  const withNumber = (fact) => RawQuestionSchema.safeParse({ ...question, evidence: [{ fact, quote: "Run zorb stop to stop the daemon." }] }).success;
  assert.equal(withNumber(2), true);
  assert.equal(withNumber(0), true);
  assert.equal(withNumber(1.5), true);
  assert.equal(withNumber("zorb stop"), false); // the fact text is no longer the key
});

test("the verifier schema still requires why, and an empty why is accepted", () => {
  assert.equal(VerifySchema.safeParse({ results: [{ ...result, why: "" }] }).success, true);
  const { why, ...without } = result;
  assert.equal(VerifySchema.safeParse({ results: [without] }).success, false);
  assert.match(VERIFY_SYSTEM, /empty string when aligned is true/);
  assert.match(GENERATE_SYSTEM, /1-based number of that key fact/);
});
