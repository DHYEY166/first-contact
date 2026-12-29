import { test } from "node:test";
import assert from "node:assert/strict";
import { leakCheck } from "../lib/leak-check.mjs";
import { dropUnaskedFacts } from "../lib/key-facts.mjs";

test("Notifiers case: short common words in prose are not leaks", () => {
  const lesson = "Send a message to the user through the provider. Each provider takes a to address.";
  for (const r of leakCheck(lesson, ["message", "to"])) assert.equal(r.leaked, false, r.fact);
});

test("a short word is a leak when it is a distinct code token", () => {
  const [a, b] = leakCheck("Required parameters: `message` and \"to\".", ["message", "to"]);
  assert.equal(a.leaked, true);
  assert.equal(b.leaked, true);
});

test("real leaks stay flagged", () => {
  const lesson = "Run supabase stop to stop the local services. The limit is 100 requests per minute.";
  const r = leakCheck(lesson, ["supabase stop", "The limit is 100 requests per minute", "limits_url"]);
  assert.deepEqual(r.map((x) => x.leaked), [true, true, false]);
  assert.equal(leakCheck("Use limits_url here.", ["limits_url"])[0].leaked, true);
});

test("dropUnaskedFacts removes the verifier's unasked facts (1-based)", () => {
  const facts = ["supabase stop", "Stopping does not reset your local database"];
  assert.deepEqual(dropUnaskedFacts(facts, [2]), ["supabase stop"]);
  assert.deepEqual(dropUnaskedFacts(facts, undefined), facts);
  assert.deepEqual(dropUnaskedFacts(facts, [1, 2]), []);
  assert.deepEqual(dropUnaskedFacts(facts, [7, "x"]), facts);
});
