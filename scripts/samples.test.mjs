import { test } from "node:test";
import assert from "node:assert/strict";
import { buildLlmsTxt, buildReportJson, buildSkillMd } from "../lib/exports.mjs";
import { SAMPLE_REPORTS, getSampleReport } from "../lib/sample-reports.ts";

const SLUGS = ["amplify-gen3", "better-auth", "supabase-cli"];

// Same arithmetic as lib/export-report.ts (exportReportFromSaved), without the "@/" aliases Node cannot resolve.
function toExportReport(sample) {
  const run = sample.run;
  const hidden = run.questions.filter((q) => q.half === "hidden");
  const leaked = (id) => (run.overlap.find((o) => o.questionId === id)?.results ?? []).some((r) => r.leaked);
  const clean = hidden.filter((q) => !leaked(q.id));
  const { __report, ...before } = run.before_results;
  const n = (w, list) => list.filter((q) => w[q.id]?.pass).length;
  return {
    docsUrl: run.docs_url,
    agentModel: __report.agentModel,
    scores: {
      before: n(before, hidden),
      after: n(run.after_results, hidden),
      total: hidden.length,
      cleanBefore: n(before, clean),
      cleanAfter: n(run.after_results, clean),
      cleanTotal: clean.length,
    },
    questions: hidden.map((q) => ({
      question: q.question,
      type: q.type,
      before: { pass: before[q.id]?.pass, reason: before[q.id]?.reason },
      after: { pass: run.after_results[q.id]?.pass, reason: run.after_results[q.id]?.reason },
      overlap: leaked(q.id),
    })),
    lesson: run.lesson,
  };
}

test("exactly the three expected slugs", () => {
  assert.deepEqual(SAMPLE_REPORTS.map((s) => s.slug), SLUGS);
  assert.equal(getSampleReport("nope"), undefined);
});

for (const slug of SLUGS) {
  const sample = getSampleReport(slug);
  test(`${slug}: data is complete`, () => {
    const run = sample.run;
    assert.equal(sample.agentModel, "Claude Haiku 4.5");
    assert.ok(sample.title && sample.domain);
    const u = new URL(run.docs_url);
    assert.match(u.protocol, /^https?:$/);
    assert.equal(sample.docsUrl, run.docs_url);
    assert.equal(u.hostname.replace(/^www\./, ""), sample.domain);
    const hidden = run.questions.filter((q) => q.half === "hidden");
    assert.equal(hidden.length, 6);
    assert.equal(run.questions.filter((q) => q.half === "lesson").length, 6);
    assert.ok(run.lesson.trim().length > 200);
    for (const q of hidden) {
      for (const w of [run.before_results[q.id], run.after_results[q.id]]) {
        assert.equal(typeof w.pass, "boolean");
        assert.ok(w.answer.length > 0 && w.reason.length > 0);
      }
    }
    assert.equal(run.before_results.__report.agentModel, "haiku-4-5");
    assert.equal(run.hidden_total, 6);
    assert.ok(run.after_score > run.before_score);
    assert.deepEqual(sample.score, { before: run.clean_before, after: run.clean_after, total: run.clean_total });
    assert.ok(run.clean_after > run.clean_before);
    assert.equal(run.clean_total + run.overlap_count, 6);
  });

  test(`${slug}: exports are valid`, () => {
    const report = toExportReport(sample);
    assert.equal(report.scores.cleanBefore, sample.run.clean_before);
    assert.equal(report.scores.cleanAfter, sample.run.clean_after);
    const md = buildSkillMd(report);
    assert.match(md, /^---\nname: [a-z0-9]+(-[a-z0-9]+)*\ndescription: "(?:[^"\\]|\\.)*"\n---\n/);
    assert.ok(md.includes(sample.run.lesson.split("\n")[0]));
    assert.ok(!md.includes("First Contact") && !md.includes("Model tested"));
    const llms = buildLlmsTxt(report);
    assert.ok(llms.trim().length > 0 && llms.includes(sample.run.docs_url));
    const json = JSON.parse(buildReportJson(report));
    assert.equal(json.questions.length, 6);
    assert.equal(json.lesson, sample.run.lesson);
    assert.equal(json.agentModel, "haiku-4-5");
  });
}
