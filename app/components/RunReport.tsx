import type { LeakResult } from "@/lib/leak-check.mjs";
import { questionResults, readReportMeta, type QResult, type SavedRun } from "@/lib/saved-run";
import { exportReportFromSaved } from "@/lib/export-report";
import ExportBar from "./ExportBar";
import RunCostCard from "./RunCostCard";
import styles from "../page.module.css";
import account from "../account.module.css";

function Pill({ result }: { result?: QResult }) {
  if (result?.pass === true) return <span className={`${styles.pill} ${styles.pillPass}`}>Pass</span>;
  if (result?.pass === false) return <span className={`${styles.pill} ${styles.pillFail}`}>Fail</span>;
  return <span className={`${styles.pill} ${styles.pillWait}`}>–</span>;
}

/** Read-only report for a saved run. Plain server-renderable markup; React escapes every value. */
export default function RunReport({ run }: { run: SavedRun }) {
  const before = questionResults(run.before_results ?? {});
  const meta = readReportMeta(run.before_results);
  const hidden = run.questions.filter((q) => q.half === "hidden");
  const lessonQs = run.questions.filter((q) => q.half === "lesson");
  const leakFor = (id: string): LeakResult[] =>
    (run.overlap.find((l) => l.questionId === id)?.results ?? []).filter((r) => r.leaked);
  const review = run.overlap.flatMap((l) => l.results).filter((r) => !r.leaked && r.review);

  return (
    <>
      <h1 className={styles.title}>First Contact report</h1>
      <p className={account.reportMeta}>
        {run.docs_url} · saved {new Date(run.created_at).toISOString().slice(0, 10)}
      </p>

      <section className={`${styles.card} ${styles.score}`} aria-label="Score">
        <div className={styles.scoreLabel}>Clean score (hidden questions with no overlap)</div>
        {run.clean_total > 0 ? (
          <>
            <div className={styles.scoreRow}>
              <span className={`${styles.scoreNum} ${styles.scoreBefore}`}>
                {run.clean_before}/{run.clean_total}
              </span>
              <span className={styles.scoreArrow} aria-label="to">
                →
              </span>
              <span className={`${styles.scoreNum} ${styles.scoreAfter}`}>
                {run.clean_after}/{run.clean_total}
              </span>
            </div>
            <div className={styles.scoreNote}>before the lesson → after the lesson</div>
          </>
        ) : (
          <div className={styles.scoreNote}>Every hidden question overlaps with the lesson, so there is no clean score.</div>
        )}
        <div className={styles.fullScore}>
          All {run.hidden_total} hidden questions: {run.before_score}/{run.hidden_total} → {run.after_score}/
          {run.hidden_total}
          {run.overlap_count > 0 ? ` (${run.overlap_count} overlap)` : ""}
        </div>
      </section>

      <RunCostCard agentModel={meta.agentModel} byok={meta.byok} runCost={meta.runCost} />
      <section className={styles.card} aria-label="Hidden questions">
        <div className={styles.cardTitle}>Hidden questions</div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Question</th>
                <th className={styles.colResult}>Before</th>
                <th className={styles.colResult}>After</th>
              </tr>
            </thead>
            <tbody>
              {hidden.map((q) => (
                <tr key={q.id}>
                  <td>
                    <span className={styles.qType}>
                      {q.type}
                      {leakFor(q.id).length > 0 && <span className={styles.overlapTag}>Overlap</span>}
                    </span>
                    {q.question}
                    {leakFor(q.id).map((r) => (
                      <span key={r.fact} className={styles.matchNote}>
                        Fact: {r.fact}
                        <br />
                        Lesson line: {r.lessonLine ?? "(no single line matches)"}
                      </span>
                    ))}
                    <details>
                      <summary className={account.answer}>Answers and grades</summary>
                      <span className={account.answer}>
                        Before: {before[q.id]?.answer ?? "(none)"}
                        {before[q.id]?.reason ? `\nGrade: ${before[q.id]?.reason}` : ""}
                      </span>
                      <span className={account.answer}>
                        After: {run.after_results[q.id]?.answer ?? "(none)"}
                        {run.after_results[q.id]?.reason ? `\nGrade: ${run.after_results[q.id]?.reason}` : ""}
                      </span>
                    </details>
                  </td>
                  <td className={styles.colResult}>
                    <Pill result={before[q.id]} />
                  </td>
                  <td className={styles.colResult}>
                    <Pill result={run.after_results[q.id]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {lessonQs.length > 0 && (
        <section className={styles.card} aria-label="Lesson questions">
          <div className={styles.cardTitle}>Lesson questions (the lesson was written from these)</div>
          <ul>
            {lessonQs.map((q) => (
              <li key={q.id} className={styles.hint}>
                {q.question}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={styles.card} aria-label="Lesson">
        <div className={styles.cardTitle}>Lesson ({run.lesson.length} characters)</div>
        <ExportBar report={exportReportFromSaved(run)} />
        <pre className={styles.lesson}>{run.lesson}</pre>
      </section>

      <section className={styles.card} aria-label="Overlap check">
        <div className={styles.cardHead}>
          <div className={styles.cardTitle}>Overlap check</div>
          <span
            className={styles.leakBadge}
            style={{
              color: run.overlap_count ? "var(--warn)" : "var(--pass)",
              background: run.overlap_count ? "var(--warn-bg)" : "var(--pass-bg)",
            }}
          >
            {run.overlap_count === 0
              ? "No overlap"
              : `${run.overlap_count} ${run.overlap_count === 1 ? "question overlaps" : "questions overlap"} with the lesson`}
          </span>
        </div>
        <p className={styles.leakText}>
          The lesson writer never saw the hidden questions, so overlap is the docs and the lesson covering the same
          facts, not a leak.
          {review.length > 0 &&
            ` ${review.length} other ${review.length === 1 ? "fact shares" : "facts share"} many words with the lesson (not counted as overlap).`}
        </p>
      </section>
    </>
  );
}
