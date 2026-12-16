// Unit test, no network:  npm run test:trim
import test from "node:test";
import assert from "node:assert/strict";
import { trimLesson } from "../lib/lesson-trim.mjs";

const MAX = 1500;

test("a lesson under the limit is returned unchanged", () => {
  assert.equal(trimLesson("a\nb\nc", MAX), "a\nb\nc");
});

test("an over-long lesson is cut at the last full line under 1,500 characters", () => {
  const lines = Array.from({ length: 40 }, (_, i) => `Line ${i}: ${"x".repeat(60)}`);
  const lesson = lines.join("\n");
  assert.ok(lesson.length > MAX);
  const out = trimLesson(lesson, MAX);
  assert.ok(out.length <= MAX, `length ${out.length}`);
  assert.ok(out.length > MAX - 80, "keeps as many whole lines as fit");
  // Every output line is a complete original line.
  for (const l of out.split("\n")) assert.ok(lines.includes(l), `partial line: ${l}`);
});

test("a line ending exactly at the limit is kept", () => {
  const first = "y".repeat(MAX);
  const out = trimLesson(`${first}\nnext line`, MAX);
  assert.equal(out, first);
});

test("a single long line with no break is cut hard at the limit", () => {
  const out = trimLesson("z".repeat(2000), MAX);
  assert.equal(out.length, MAX);
});
