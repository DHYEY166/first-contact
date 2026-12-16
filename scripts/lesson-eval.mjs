// Lesson experiment against a deployed environment.
//   BASE_URL=https://<preview-host> QUESTIONS=/tmp/fc/questions.json DOC_URL=<docs url> \
//     node scripts/lesson-eval.mjs [--runs 2] [--out results.json]
// Runs home mode N times without a lesson and N times with one, grading every answer.
// The lesson is built from the lesson half only; the leak check against the hidden
// half runs here, because /api/lesson never sees the hidden half.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { leakCheck } from "../lib/leak-check.mjs";

export { leakCheck };


// ── Runner ────────────────────────────────────────────────────────────────────
async function main() {
  const BASE_URL = process.env.BASE_URL?.replace(/\/$/, "");
  const QUESTIONS = process.env.QUESTIONS;
  const DOC_URL = process.env.DOC_URL;
  if (!BASE_URL || !QUESTIONS || !DOC_URL) throw new Error("Set BASE_URL, QUESTIONS and DOC_URL");
  const arg = (name, dflt) => {
    const i = process.argv.indexOf(name);
    return i > -1 ? process.argv[i + 1] : dflt;
  };
  const RUNS = Number(arg("--runs", "2"));
  const OUT = arg("--out", "lesson-eval-results.json");

  const questions = JSON.parse(fs.readFileSync(QUESTIONS, "utf8"));
  const lessonQs = questions.filter((q) => q.half === "lesson");
  const hiddenQs = questions.filter((q) => q.half === "hidden");

  const post = async (path, body, timeoutMs = 90_000) => {
    const res = await fetch(BASE_URL + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload: Buffer.from(JSON.stringify(body)).toString("base64") }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const raw = await res.text();
    try {
      return { status: res.status, body: JSON.parse(raw) };
    } catch {
      return { status: res.status, body: { error: `non-JSON response: ${raw.slice(0, 80)}` } };
    }
  };

  // 1. Lesson, from the lesson half only (question + keyFacts, nothing else).
  const lessonRes = await post("/api/lesson", {
    url: DOC_URL,
    questions: lessonQs.map((q) => ({ question: q.question, keyFacts: q.keyFacts })),
  });
  const errors = [];
  if (lessonRes.status !== 200) {
    console.log("LESSON ERROR", lessonRes.status, lessonRes.body.error);
    process.exit(1);
  }
  const lesson = lessonRes.body.lesson;

  // 2. Leak check against the hidden half.
  const leak = leakCheck(lesson, hiddenQs.flatMap((q) => q.keyFacts));

  // 3. Runs.
  async function runOnce(label, withLesson) {
    const results = [];
    const queue = [...questions];
    const worker = async () => {
      for (let q = queue.shift(); q; q = queue.shift()) {
        const r = { id: q.id, half: q.half };
        const body = { question: q.question, url: DOC_URL, startMode: "home" };
        if (withLesson) body.lesson = lesson;
        try {
          const a = await post("/api/answer", body);
          if (a.status !== 200) throw new Error(`answer HTTP ${a.status}: ${a.body.error}`);
          Object.assign(r, { fetches: a.body.fetches, pagesRead: a.body.pagesRead, emptyPages: a.body.emptyPages });
          const g = await post("/api/grade", { question: q.question, keyFacts: q.keyFacts, answer: a.body.answer }, 60_000);
          if (g.status !== 200) throw new Error(`grade HTTP ${g.status}: ${g.body.error}`);
          r.pass = g.body.pass;
          r.reason = g.body.reason;
        } catch (e) {
          r.error = String(e.message ?? e);
          errors.push(`${label} ${q.id}: ${r.error}`);
        }
        results.push(r);
      }
    };
    // Sequential by default: parallel runs hit Bedrock "Too many requests" throttling.
    await Promise.all(Array.from({ length: Number(process.env.CONCURRENCY ?? 1) }, worker));
    results.sort((x, y) => Number(x.id.slice(1)) - Number(y.id.slice(1)));
    const score = (half) => {
      const rs = results.filter((r) => r.half === half);
      return { pass: rs.filter((r) => r.pass === true).length, total: rs.length, errored: rs.filter((r) => r.error).length };
    };
    return { label, withLesson, hidden: score("hidden"), lesson: score("lesson"), results };
  }

  const runs = [];
  for (let i = 1; i <= RUNS; i++) runs.push(await runOnce(`no-lesson #${i}`, false));
  for (let i = 1; i <= RUNS; i++) runs.push(await runOnce(`with-lesson #${i}`, true));

  fs.writeFileSync(OUT, JSON.stringify({ lesson, leak, runs, errors }, null, 1));

  const fmt = (s) => `${s.pass}/${s.total}${s.errored ? ` (${s.errored} errored)` : ""}`;
  console.log("\n=== SCORES ===");
  for (const r of runs) console.log(`${r.label.padEnd(15)} hidden ${fmt(r.hidden)}   lesson-half ${fmt(r.lesson)}`);
  console.log(`\n=== LESSON (${lesson.length} chars) ===\n${lesson}`);
  console.log("\n=== LEAK CHECK ===");
  for (const l of leak) {
    console.log(`${l.leaked ? "LEAK" : l.review ? "REVIEW" : "ok  "} coverage=${l.coverage} overlap=${l.trigramOverlap} verbatim=${l.verbatim} | ${l.fact}${l.leaked ? `  [${l.sharedPhrases.join(" | ")}]` : ""}`);
  }
  console.log(leak.some((l) => l.leaked) ? "RESULT: FAIL" : "RESULT: PASS");
  console.log("\n=== ERRORS ===");
  console.log(errors.length ? errors.join("\n") : "none");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
