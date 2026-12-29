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

test("grader accepts equivalent values only when the meaning is unchanged", () => {
  assert.match(GRADE_SYSTEM, /localhost, 127\.0\.0\.1 and ::1 are the same local address when the port and path match/);
  assert.match(GRADE_SYSTEM, /0\.0\.0\.0 is a bind address, not the same destination, so it is not equivalent/);
  assert.doesNotMatch(GRADE_SYSTEM, /(?:127\.0\.0\.1|::1) (?:or|and) 0\.0\.0\.0|or 0\.0\.0\.0 for a local address/);
  assert.match(GRADE_SYSTEM, /trailing slash is the same/);
  assert.match(GRADE_SYSTEM, /do not change it\. A quoted string value whose content differs is a different value/);
  assert.match(GRADE_SYSTEM, /same flags in a different order/);
  assert.match(GRADE_SYSTEM, /different port, host name, credential, flag value or command is not equivalent/);
});

test("identifier prefixes match only when the final name is the same and no other module is named", () => {
  assert.match(GRADE_SYSTEM, /only when the final name is identical and the answer does not name a different module or class/);
  assert.match(GRADE_SYSTEM, /Client\.get and get are equivalent; OtherClient\.get is not/);
});

test("grader does not claim to see the docs and uses the most reasonable reading", () => {
  assert.match(GRADE_SYSTEM, /You do not have the documentation/);
  assert.match(GRADE_SYSTEM, /most reasonable meaning given the question/);
  assert.doesNotMatch(GRADE_SYSTEM, /way the documentation means|the documentation says is false|key fact or the documentation/);
  assert.match(GRADE_SYSTEM, /only when the answer states something the key fact rules out/);
});

test("extra detail agrees only when consistent with the key fact", () => {
  assert.match(GRADE_SYSTEM, /only when that detail is consistent with it/);
  assert.match(GRADE_SYSTEM, /Detail that conflicts with the key fact fails/);
  assert.match(GRADE_SYSTEM, /Linux and macOS on Apple silicon/);
});

test("grader passes one valid item for a singular question, all items for a plural one", () => {
  assert.match(GRADE_SYSTEM, /asks for ONE item .* naming one of them passes/);
  assert.match(GRADE_SYSTEM, /every one is required/);
  assert.match(GRADE_SYSTEM, /PASS only if every in-scope key fact is stated/);
});

test("generator and verifier avoid singular questions with several valid answers", () => {
  assert.match(GENERATE_SYSTEM, /do not write a singular question/);
  assert.match(GENERATE_SYSTEM, /spelled out/);
  assert.match(VERIFY_SYSTEM, /question is singular .* several different items/);
  assert.match(VERIFY_SYSTEM, /read in two different ways/);
});
