import { test } from "node:test";
import assert from "node:assert/strict";
import { buildExportFilename, buildLlmsTxt, buildReportJson, buildSkillMd, slugFromUrl } from "../lib/exports.mjs";

const report = {
  docsUrl: "https://www.Example.com/docs/Getting Started?x=1",
  agentModel: "haiku-4-5",
  scores: { before: 1, after: 3, total: 4, cleanBefore: 1, cleanAfter: 2, cleanTotal: 3 },
  runCost: { costUsd: 0.0123, inputTokens: 100, outputTokens: 50 },
  questions: [
    { question: "What is the limit?", type: "limit", before: { pass: false, reason: "wrong" }, after: { pass: true, reason: "ok" }, overlap: true },
    { question: "Which header?", type: "api", before: { pass: true }, after: { pass: true, reason: "ok" } },
  ],
  lesson: "# Example\n\nIntro text.\n\n- Limit is **100** per minute.\n- Auth uses X-Key header.\n\nSee https://example.com/docs/limits, and (https://example.com/api).\n",
  apiKey: "sk-SECRET",
  byokKey: "sk-SECRET",
};

test("slug is kebab-case and safe", () => {
  assert.equal(slugFromUrl("https://www.Example.com/docs/Getting Started?x=1"), "example-com-docs-getting-started");
  for (const bad of ["", "not a url", "javascript:alert(1)", "https://x.com/../../etc/passwd", "https://日本.jp/✓", "a".repeat(300)]) {
    const s = slugFromUrl(bad);
    assert.match(s, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(s.length <= 48);
  }
});

test("SKILL.md has valid YAML frontmatter, lesson and metadata", () => {
  const md = buildSkillMd(report);
  const m = /^---\nname: ([^\n]+)\ndescription: ("(?:[^"\\]|\\.)*")\n---\n/.exec(md);
  assert.ok(m, "frontmatter");
  assert.match(m[1], /^[a-z0-9]+(-[a-z0-9]+)*$/);
  const desc = JSON.parse(m[2]);
  assert.match(desc, /^Load when/);
  assert.ok(!desc.includes("\n"));
  assert.ok(md.includes("- Limit is **100** per minute."));
  assert.ok(md.includes("Source: https://www.Example.com/docs/Getting Started?x=1"));
  assert.ok(md.includes("Model tested: Claude Haiku 4.5"));
  assert.ok(md.includes("1/4 -> 3/4"));
});

test("SKILL.md description survives quotes and colons", () => {
  const md = buildSkillMd({ ...report, docsUrl: 'https://a.com/x"y: z' });
  const m = /\ndescription: ("(?:[^"\\]|\\.)*")\n---/.exec(md);
  assert.ok(m);
  assert.equal(typeof JSON.parse(m[1]), "string");
});

test("llms.txt follows llmstxt.org structure", () => {
  const t = buildLlmsTxt(report);
  const lines = t.split("\n");
  assert.equal(lines[0], "# example.com");
  assert.match(lines[2], /^> .+/);
  assert.ok(lines.includes("## Docs"));
  assert.ok(lines.includes("## Guidance"));
  assert.ok(lines.indexOf("## Docs") < lines.indexOf("## Guidance"));
  assert.ok(t.includes("- [https://example.com/docs/limits](https://example.com/docs/limits)"));
  assert.ok(t.includes("- [https://example.com/api](https://example.com/api)"));
  assert.ok(!t.includes("limits,"));
  assert.ok(t.includes("- Limit is 100 per minute."));
  assert.ok(t.includes("- Auth uses X-Key header."));
});

test("llms.txt falls back to sentences when the lesson has no list", () => {
  const t = buildLlmsTxt({ ...report, lesson: "First fact. Second fact." });
  assert.ok(t.includes("- First fact.\n- Second fact."));
});

test("report.json has the schema and no secrets", () => {
  const raw = buildReportJson(report);
  const j = JSON.parse(raw);
  assert.deepEqual(Object.keys(j), ["docsUrl", "agentModel", "scores", "runCost", "questions", "lesson"]);
  assert.equal(j.agentModel, "haiku-4-5");
  assert.deepEqual(j.runCost, { costUsd: 0.0123, inputTokens: 100, outputTokens: 50 });
  assert.deepEqual(j.questions[0], {
    question: "What is the limit?",
    type: "limit",
    before: { pass: false, reason: "wrong" },
    after: { pass: true, reason: "ok" },
    overlap: true,
  });
  assert.equal(j.questions[1].overlap, false);
  assert.ok(raw.includes('\n  "docsUrl"'), "pretty printed");
  assert.ok(!/sk-SECRET|apiKey|byokKey/.test(raw));
  assert.ok(!/key/i.test(Object.keys(j).concat(Object.keys(j.runCost)).join(" ")));
});

test("report.json for a BYOK run keeps provider and model only", () => {
  const j = JSON.parse(
    buildReportJson({ ...report, agentModel: undefined, byok: { provider: "openai", modelId: "gpt-x", key: "sk-SECRET" }, runCost: { costUsd: null, inputTokens: 1, outputTokens: 2 } }),
  );
  assert.deepEqual(j.agentModel, { provider: "openai", modelId: "gpt-x" });
  assert.equal(j.runCost.costUsd, null);
  assert.ok(!JSON.stringify(j).includes("sk-SECRET"));
});

test("filenames are clean and safe", () => {
  assert.equal(buildExportFilename(report.docsUrl, "skill"), "example-com-docs-getting-started-SKILL.md");
  assert.equal(buildExportFilename("https://docs.stripe.com/api", "llms"), "docs-stripe-com-api-llms.txt");
  assert.equal(buildExportFilename("https://docs.stripe.com/api", "report"), "docs-stripe-com-api-report.json");
  for (const bad of ["../../etc/passwd", 'https://a.com/"; rm -rf /', "https://a.com/%2e%2e/\\x", ""]) {
    for (const k of ["skill", "llms", "report"]) {
      const f = buildExportFilename(bad, k);
      assert.match(f, /^[a-z0-9-]+-(SKILL\.md|llms\.txt|report\.json)$/);
    }
  }
  assert.throws(() => buildExportFilename("https://a.com", "exe"));
});
