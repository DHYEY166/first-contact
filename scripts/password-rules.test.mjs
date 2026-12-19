// Unit test, no network:  npm run test:password
import test from "node:test";
import assert from "node:assert/strict";
import { isStrongPassword, passwordProblems } from "../lib/password-rules.mjs";

test("valid strong password", () => {
  assert.equal(isStrongPassword("Str0ng!Pass"), true);
  assert.deepEqual(passwordProblems("Str0ng!Pass"), []);
});
test("missing uppercase", () => assert.deepEqual(passwordProblems("str0ng!pass"), ["upper"]));
test("missing lowercase", () => assert.deepEqual(passwordProblems("STR0NG!PASS"), ["lower"]));
test("missing number", () => assert.deepEqual(passwordProblems("Strong!Pass"), ["number"]));
test("missing symbol", () => assert.deepEqual(passwordProblems("Str0ngPass1"), ["symbol"]));
test("too short", () => {
  assert.deepEqual(passwordProblems("Aa1!"), ["length"]);
  assert.equal(isStrongPassword("Aa1!xyz"), false);
});
