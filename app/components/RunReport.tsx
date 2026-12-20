import type { LeakResult } from "@/lib/leak-check.mjs";
import { questionResults, readReportMeta, type SavedRun } from "@/lib/saved-run";
import { exportReportFromSaved } from "@/lib/export-report";
import ExportBar from "./ExportBar";
import { describeModelCost, KpiGrid, LessonStudio, QuestionAudit, type AuditRow } from "./report-parts";
import styles from "../page.module.css";

/** Read-only report for a saved run. Plain server-renderable markup; React escapes every value. */
export default function RunReport({ run }: { run: SavedRun }) {
  const before = questionResults(run.before_results ?? {});
  const meta = readReportMeta(run.before_results);
  const hidden = run.questions.filter((q) => q.half === "hidden");
  const lessonQs = run.questions.filter((q) => q.half === "lesson");
  const leakFor = (id: string): LeakResult[] =>
    (run.overlap.find((l) => l.questionId === id)?.results ?? []).filter((r) => r.leaked);
  const review = run.overlap.flatMap((l) => l.results).filter((r) => !r.leaked && r.review);
  const mc = describeModelCost(meta.agentModel, meta.byok, meta.runCost);

  const rows: AuditRow[] = hidden.map((q) => ({
    id: q.id,
    type: q.type,
    question: q.question,
    overlaps: leakFor(q.id).map((r) => ({ fact: r.fact, lessonLine: r.lessonLine })),
    before: before[q.id],
    after: run.after_results[q.id],
  }));

  return (
    <>
      <h1 className={styles.reportTitle}>First Contact report</h1>
      <p className={styles.reportMeta}>
        <span className={styles.mono}>{run.docs_url}</span> · saved {new Date(run.created_at).toISOString().slice(0, 10)}
      </p>
      <KpiGrid
        clean={{ before: run.clean_before, after: run.clean_after, total: run.clean_total }}
        all={{ before: run.before_score, after: run.after_score, total: run.hidden_total }}
        overlapCount={run.overlap_count}
        {...mc}
      />
      <QuestionAudit rows={rows} />
      {lessonQs.length > 0 && (
        <section className={styles.section} aria-label="Lesson questions">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>Lesson questions</h2>
            <span className={styles.sectionNote}>The lesson was written from these</span>
          </div>
          <ul className={`${styles.panel} ${styles.plainList}`}>
            {lessonQs.map((q) => (
              <li key={q.id}>{q.question}</li>
            ))}
          </ul>
        </section>
      )}
      <LessonStudio text={run.lesson} actions={<ExportBar report={exportReportFromSaved(run)} />} />
      <section className={styles.section} aria-label="Overlap check">
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle}>Overlap check</h2>
        </div>
        <div className={`${styles.panel} ${styles.panelPad}`}>
          <p className={styles.leakText}>
            The lesson writer never saw the hidden questions, so overlap is the docs and the lesson covering the same
            facts, not a leak.
            {run.overlap_count > 0 &&
              ` ${run.overlap_count} ${run.overlap_count === 1 ? "question overlaps" : "questions overlap"} with the lesson.`}
            {review.length > 0 &&
              ` ${review.length} other ${review.length === 1 ? "fact shares" : "facts share"} many words with the lesson (not counted as overlap).`}
          </p>
        </div>
      </section>
    </>
  );
}
