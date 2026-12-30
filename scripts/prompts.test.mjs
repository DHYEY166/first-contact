import { test } from "node:test";
import assert from "node:assert/strict";
import { GENERATE_SYSTEM, GRADE_EVIDENCE_RULES, GRADE_SYSTEM, VERIFY_SYSTEM } from "../lib/prompts.mjs";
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


test("verifier rejects unasked facts, not only misplaced ones", () => {
  assert.match(VERIFY_SYSTEM, /would not be needed to answer exactly what was asked/);
  assert.match(VERIFY_SYSTEM, /Do not judge wording/);
});


test("leak check still flags a hidden fact copied into a lesson", () => {
  const [hit, miss] = leakCheck("Python 3.10 or newer is required.", ["Python 3.10 or newer is required", "Uses a limits_url endpoint"]);
  assert.equal(hit.leaked, true);
  assert.equal(miss.leaked, false);
});







const ALL = { GENERATE_SYSTEM, VERIFY_SYSTEM, GRADE_SYSTEM, GRADE_EVIDENCE_RULES };
test("an unasked detail never fails, and the rule is general", () => {
  assert.match(GRADE_SYSTEM, /An unasked detail never causes a FAIL, whether the answer leaves it out or includes it/);
  assert.match(GRADE_SYSTEM, /what a command prints or does afterwards/);
  assert.match(GRADE_SYSTEM, /does not ask about is out of scope/);
  assert.match(GENERATE_SYSTEM, /what it prints afterwards/);
  assert.match(VERIFY_SYSTEM, /unaskedFacts/);
  assert.match(VERIFY_SYSTEM, /would not be needed to answer exactly what was asked/);
});
test("grader stays strict on asked facts and on conflicts", () => {
  assert.match(GRADE_SYSTEM, /For every key fact the question does ask for, be strict/);
  assert.match(GRADE_SYSTEM, /PASS only if every in-scope key fact is stated/);
  assert.match(GRADE_SYSTEM, /nothing in the answer conflicts with any key fact/);
});
test("an added claim that contradicts or goes beyond a key fact's limits fails", () => {
  assert.match(GRADE_SYSTEM, /FAIL when the answer adds a claim that contradicts a key fact, or that goes beyond the limits a key fact states/);
  assert.match(GRADE_SYSTEM, /closed set/);
  assert.match(GRADE_SYSTEM, /naming an extra member of that set is a conflict, not "additional correct information"/);
  assert.match(GRADE_SYSTEM, /only when it is consistent with the key facts and stays within their stated limits/);
  assert.match(GENERATE_SYSTEM, /closed set/);
});
test("singular or plural is decided by the question's wording", () => {
  assert.match(GRADE_SYSTEM, /The wording of the question decides, not the number of key facts and not words inside a command name/);
  assert.match(GRADE_SYSTEM, /naming one correct item passes/);
  assert.match(GRADE_SYSTEM, /plural question .* needs every item/);
  assert.match(GRADE_SYSTEM, /parts of one answer, every part is required/);
  assert.match(GENERATE_SYSTEM, /wording of the question decides how many items it asks for/);
  assert.match(GENERATE_SYSTEM, /do not write a singular question/);
  assert.match(VERIFY_SYSTEM, /singular by its wording .* several different items/);
  assert.match(VERIFY_SYSTEM, /read in two different ways/);
});
test("equivalent-value rules are kept", () => {
  assert.match(GRADE_SYSTEM, /localhost, 127\.0\.0\.1 and ::1 are the same local address when the port and path match/);
  assert.match(GRADE_SYSTEM, /0\.0\.0\.0 is a bind address, not the same destination, so it is not equivalent/);
  assert.match(GRADE_SYSTEM, /trailing slash is the same/);
  assert.match(GRADE_SYSTEM, /A quoted string value whose content differs is a different value/);
  assert.match(GRADE_SYSTEM, /same flags in a different order/);
  assert.match(GRADE_SYSTEM, /only when the final name is identical and the answer does not name a different module or class/);
  assert.match(GRADE_SYSTEM, /different port, host name, credential, flag value or command is not equivalent/);
});
test("the grader does not claim to see the docs and uses the most reasonable reading", () => {
  assert.match(GRADE_SYSTEM, /You do not have the documentation/);
  assert.match(GRADE_SYSTEM, /most reasonable meaning given the question/);
  assert.doesNotMatch(GRADE_SYSTEM, /way the documentation means|the documentation says is false|key fact or the documentation/);
  assert.match(GRADE_SYSTEM, /only when the answer states something the key fact rules out/);
});
test("no example from a benchmarked docs site remains in any prompt", () => {
  const banned = [/supabase/i, /amplify/i, /apple silicon/i, /127\.0\.0\.1:\d+/, /54322/, /psql/i, /postgres/i, /notifiers/i, /pynamodb/i, /zappa/i, /pushover/i, /better-auth/i, /macos/i, /\blinux\b/i, /Client\.get/, /\bbranch/i, /does not reset/i];
  for (const [name, text] of Object.entries(ALL)) for (const re of banned) assert.doesNotMatch(text, re, `${name} contains ${re}`);
  for (const [name, text] of Object.entries(ALL)) {
    if (name !== "GRADE_EVIDENCE_RULES") assert.match(text, /zorb|Zorb|fictional/, `${name} should use the fictional tool`);
  }
});
test("generator asks for one verbatim quote per key fact", () => {
  assert.match(GENERATE_SYSTEM, /return evidence/);
  assert.match(GENERATE_SYSTEM, /copied word for word from the documentation text/);
  assert.match(GENERATE_SYSTEM, /never more than 600/);
});
