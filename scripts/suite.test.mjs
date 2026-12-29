import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildCombinedLlmsTxt,
  buildCombinedSkillMd,
  buildCombinedSuiteJson,
  buildSuiteFilename,
  computeSuiteSummary,
  parseSuiteUrls,
} from "../lib/suite.mjs";

const items = [
  {
    url: "https://docs.a.com/start",
    runId: "aaaaaaaaaaaa",
    status: "ok",
    lesson: "# A lesson\n\n- Limit is 100.\n```\n# not a heading\n```",
    cleanBefore: 1,
    cleanAfter: 4,
    cleanTotal: 5,
    allBefore: 2,
    allAfter: 5,
    allTotal: 6,
    overlapCount: 1,
    costUsd: 0.01,
  },
  { url: "https://docs.b.com/x", runId: "bbbbbbbbbbbb", status: "ok", lesson: "- B fact | pipe", cleanBefore: 2, cleanAfter: 3, cleanTotal: 6, allBefore: 2, allAfter: 3, allTotal: 6, costUsd: 0.02 },
  { url: "https://docs.c.com/", status: "error", error: "Could not fetch the docs", cleanBefore: 9, cleanTotal: 9 },
];
const suite = { id: "sssssssssss1", name: 'Better "Auth": getting started', agentModel: "haiku-4-5", createdAt: "2026-01-02T03:04:05Z", items };

test("parseSuiteUrls trims, drops blanks, dedupes in order", () => {
  const r = parseSuiteUrls("  https://a.com/x \n\n\nhttps://b.com\r\nhttps://a.com/x\n");
  assert.deepEqual(r, { urls: ["https://a.com/x", "https://b.com"], error: null });
});

test("parseSuiteUrls enforces 2 to 5 unique URLs", () => {
  assert.match(parseSuiteUrls("").error, /at least 2/);
  assert.match(parseSuiteUrls("https://a.com\nhttps://a.com").error, /at least 2/);
  const six = Array.from({ length: 6 }, (_, i) => `https://a${i}.com`).join("\n");
  assert.match(parseSuiteUrls(six).error, /at most 5/);
  assert.equal(parseSuiteUrls(six.split("\n").slice(0, 5).join("\n")).error, null);
});

test("parseSuiteUrls rejects bad scheme and unparseable URLs", () => {
  assert.match(parseSuiteUrls("https://a.com\nftp://b.com").error, /http:\/\/ or https:\/\//);
  assert.match(parseSuiteUrls("https://a.com\nb.com/docs").error, /http:\/\/ or https:\/\//);
  assert.match(parseSuiteUrls("https://a.com\nhttps://").error, /not a valid URL/);
  assert.deepEqual(parseSuiteUrls("javascript:alert(1)\nhttps://a.com").urls, []);
  assert.equal(parseSuiteUrls(undefined).urls.length, 0);
});

test("computeSuiteSummary sums succeeded items only", () => {
  assert.deepEqual(computeSuiteSummary(items), {
    succeededCount: 2,
    failedCount: 1,
    cleanBefore: 3,
    cleanAfter: 7,
    cleanTotal: 11,
    allBefore: 4,
    allAfter: 8,
    allTotal: 12,
    totalCostUsd: 0.03,
  });
});

test("computeSuiteSummary: null cost when no item has a numeric cost, tolerates missing fields", () => {
  const s = computeSuiteSummary([{ status: "ok", costUsd: null }, { status: "ok" }, { status: "error" }]);
  assert.equal(s.totalCostUsd, null);
  assert.equal(s.succeededCount, 2);
  assert.equal(s.failedCount, 1);
  assert.equal(s.cleanTotal, 0);
  assert.equal(computeSuiteSummary([]).totalCostUsd, null);
  assert.equal(computeSuiteSummary([{ status: "ok", costUsd: 0 }]).totalCostUsd, 0);
});

test("combined SKILL.md has valid frontmatter and a ## per succeeded URL", () => {
  const md = buildCombinedSkillMd(suite);
  const m = /^---\nname: ([^\n]+)\ndescription: ("(?:[^"\\]|\\.)*")\n---\n/.exec(md);
  assert.ok(m, "frontmatter");
  assert.match(m[1], /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(typeof JSON.parse(m[2]) === "string");
  assert.doesNotMatch(md, /First Contact|Verified by|Model tested|->|\| URL \|/i);
  assert.match(md, /^## https:\/\/docs\.a\.com\/start$/m);
  assert.match(md, /^## https:\/\/docs\.b\.com\/x$/m);
  assert.doesNotMatch(md, /docs\.c\.com/);
  assert.equal((md.match(/^## /gm) ?? []).length, 2);
  assert.doesNotMatch(md, /^# A lesson/m); // lesson headings are demoted
  assert.match(md, /^### A lesson/m);
  assert.match(md, /^# not a heading$/m); // code fence content is untouched
  assert.match(md, /B fact \| pipe/);
});

test("combined llms.txt lists succeeded URLs and their lessons", () => {
  const t = buildCombinedLlmsTxt(suite);
  assert.match(t, /^# Better "Auth": getting started\n\n> /);
  assert.match(t, /- \[https:\/\/docs\.a\.com\/start\]\(https:\/\/docs\.a\.com\/start\)/);
  assert.match(t, /Limit is 100/);
  assert.match(t, /B fact/);
  assert.doesNotMatch(t, /docs\.c\.com/);
  assert.doesNotMatch(t, /First Contact|Verified by|Model tested|hidden questions|->|haiku/i);
});

test("combined JSON has summary and per-URL results, and drops unknown fields", () => {
  const out = buildCombinedSuiteJson(suite, [...items.slice(0, 1), { ...items[2], apiKey: "sk-SECRET" }]);
  assert.equal(out.name, suite.name);
  assert.equal(out.summary.succeededCount, 1);
  assert.equal(out.results.length, 2);
  assert.equal(out.results[0].scores.cleanAfter, 4);
  assert.equal(out.results[0].costUsd, 0.01);
  assert.deepEqual(out.results[1], { url: "https://docs.c.com/", runId: null, status: "error", error: "Could not fetch the docs" });
  assert.doesNotMatch(JSON.stringify(out), /SECRET/);
});

test("suite filenames are safe", () => {
  assert.equal(buildSuiteFilename("Better Auth", "skill"), "better-auth-suite-SKILL.md");
  assert.match(buildSuiteFilename("../../x\n", "llms"), /^[a-z0-9-]+-suite-llms\.txt$/);
  assert.equal(buildSuiteFilename("", "report"), "docs-suite-suite-report.json");
  assert.throws(() => buildSuiteFilename("x", "nope"));
});

test("suite description and llms.txt headings use project names", () => {
  const z = { name: "Zappa", items: [{ url: "https://raw.githubusercontent.com/zappa/Zappa/master/README.md", status: "ok", lesson: "- fact" }] };
  const desc = JSON.parse(/\ndescription: ("(?:[^"\\]|\\.)*")\n/.exec(buildCombinedSkillMd(z))[1]);
  assert.match(desc, /against these docs: zappa\./);
  assert.match(buildCombinedLlmsTxt(z), /^## zappa$/m);
});
