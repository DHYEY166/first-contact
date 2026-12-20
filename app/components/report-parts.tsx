import Link from "next/link";
import type { ReactNode } from "react";
import { formatCostUsd, resolveCuratedModel, type ModelKey } from "@/lib/cost.mjs";
import { BYOK_PROVIDER_LABELS, type ByokInfo } from "@/lib/byok.mjs";
import type { QResult, RunCost } from "@/lib/saved-run";
import styles from "../page.module.css";

// Presentational pieces shared by the saved report, the sample report, the suite report and the live run on the home page.
// No hooks and no browser APIs, so they render on the server and in client components. React escapes every value.

// ── Breadcrumb and action bar ────────────────────────────────────────────────

export function ReportHeader({
  crumbs,
  actions,
}: {
  crumbs: { label: string; href?: string }[];
  actions?: ReactNode;
}) {
  return (
    <div className={styles.crumbBar}>
      <nav aria-label="Breadcrumb">
        <ol className={styles.crumbs}>
          {crumbs.map((c, i) => (
            <li key={`${i}-${c.label}`} className={styles.crumb}>
              {i > 0 && (
                <span className={styles.crumbSep} aria-hidden>
                  /
                </span>
              )}
              {c.href ? (
                <Link href={c.href} className={styles.crumbLink}>
                  {c.label}
                </Link>
              ) : (
                <span className={styles.crumbCurrent} aria-current="page">
                  {c.label}
                </span>
              )}
            </li>
          ))}
        </ol>
      </nav>
      {actions && <div className={styles.crumbActions}>{actions}</div>}
    </div>
  );
}

// ── Model and cost ───────────────────────────────────────────────────────────

/** Model name and cost strings for a run. Runs saved before cost tracking have neither. */
export function describeModelCost(agentModel?: ModelKey, byok?: ByokInfo, runCost?: RunCost) {
  const tokens = runCost
    ? `${runCost.inputTokens.toLocaleString("en-US")} in · ${runCost.outputTokens.toLocaleString("en-US")} out tokens`
    : undefined;
  if (byok) {
    const provider = BYOK_PROVIDER_LABELS[byok.provider];
    const billed = `Billed to your ${provider} key`;
    if (!runCost) return { model: byok.modelId, modelSub: provider, cost: "Not recorded", costSub: billed };
    // A model outside the pricing map has real token counts but no exact rate: show that, never $0.00.
    if (runCost.costUsd === null) {
      return { model: byok.modelId, modelSub: provider, cost: "Custom rate", costSub: `${billed} · no exact USD rate · ${tokens}` };
    }
    return { model: byok.modelId, modelSub: provider, cost: formatCostUsd(runCost.costUsd), costSub: `${billed} · ${tokens}` };
  }
  const model = agentModel ? resolveCuratedModel(agentModel) : null;
  return {
    model: model?.label ?? "Not recorded",
    modelSub: model ? "AWS Bedrock" : undefined,
    cost: runCost ? formatCostUsd(runCost.costUsd ?? 0) : "Not recorded",
    costSub: tokens,
  };
}

// ── KPI summary ──────────────────────────────────────────────────────────────

const trendOf = (before: number, after: number) => (after > before ? "trendUp" : after < before ? "trendDown" : "trendFlat");

export function DeltaBadge({ before, after }: { before: number; after: number }) {
  const d = after - before;
  const cls = d > 0 ? styles.deltaUp : d < 0 ? styles.deltaDown : styles.deltaFlat;
  return (
    <span className={`${styles.delta} ${cls}`} aria-label={`Change of ${d > 0 ? "+" : ""}${d}`}>
      {d > 0 ? `+${d}` : d}
    </span>
  );
}

function ScorePair({ before, after, total }: { before: number; after: number; total: number }) {
  return (
    <div className={styles.kpiScore}>
      <span className={styles.kpiBefore}>
        {before}/{total}
      </span>
      <span className={styles.kpiArrow} aria-label="to">
        →
      </span>
      <span className={styles[trendOf(before, after)]}>
        {after}/{total}
      </span>
    </div>
  );
}

export interface KpiProps {
  clean: { before: number; after: number; total: number };
  all: { before: number; after: number; total: number };
  overlapCount: number;
  model: string;
  modelSub?: string;
  cost: string;
  costSub?: string;
  /** Wording for plural sources, for example "lessons" in a suite. */
  plural?: boolean;
}

export function KpiGrid({ clean, all, overlapCount, model, modelSub, cost, costSub, plural }: KpiProps) {
  return (
    <section className={styles.kpiGrid} aria-label="Summary">
      <div className={styles.kpiTile}>
        <div className={styles.kpiLabel}>Clean score</div>
        {clean.total > 0 ? (
          <div className={styles.kpiRow}>
            <ScorePair {...clean} />
            <DeltaBadge before={clean.before} after={clean.after} />
          </div>
        ) : (
          <div className={styles.kpiValueMuted}>n/a</div>
        )}
        <div className={styles.kpiSub}>
          {clean.total > 0
            ? `Hidden questions with no overlap, before → after the ${plural ? "lessons" : "lesson"}`
            : `Every hidden question overlaps with the ${plural ? "lessons" : "lesson"}`}
        </div>
      </div>
      <div className={styles.kpiTile}>
        <div className={styles.kpiLabel}>All {all.total} hidden</div>
        {all.total > 0 ? (
          <div className={styles.kpiRow}>
            <ScorePair {...all} />
            <DeltaBadge before={all.before} after={all.after} />
          </div>
        ) : (
          <div className={styles.kpiValueMuted}>n/a</div>
        )}
        <div className={styles.kpiSub}>Including questions that overlap</div>
      </div>
      <div className={styles.kpiTile}>
        <div className={styles.kpiLabel}>Overlap check</div>
        <div className={styles.kpiRow}>
          <span className={`${styles.statusPill} ${overlapCount === 0 ? styles.statusClean : styles.statusOverlap}`}>
            {overlapCount === 0 ? "Clean" : `${overlapCount} overlap`}
          </span>
        </div>
        <div className={styles.kpiSub}>
          {overlapCount === 0 ? `No hidden question repeats a lesson fact` : "Counted out of the clean score"}
        </div>
      </div>
      <div className={styles.kpiTile}>
        <div className={styles.kpiLabel}>Model &amp; cost</div>
        <div className={styles.kpiModel}>{model}</div>
        <div className={styles.kpiCost}>{cost}</div>
        <div className={styles.kpiSub}>{[modelSub, costSub].filter(Boolean).join(" · ") || "\u00a0"}</div>
      </div>
    </section>
  );
}

// ── Question audit ───────────────────────────────────────────────────────────

export function CategoryPill({ type }: { type: string }) {
  return <span className={`${styles.cat} ${type.toLowerCase() === "trap" ? styles.catTrap : ""}`}>{type}</span>;
}

export function ResultPill({ result, pending = "wait" }: { result?: QResult; pending?: "wait" | "active" }) {
  if (result?.pass === true) return <span className={`${styles.pill} ${styles.pillPass}`}>Pass</span>;
  if (result?.pass === false) return <span className={`${styles.pill} ${styles.pillFail}`}>Fail</span>;
  return (
    <span className={`${styles.pill} ${styles.pillWait}`} aria-label={pending === "active" ? "In progress" : "Waiting"}>
      {pending === "active" ? <span className={styles.spinner} aria-hidden /> : "–"}
    </span>
  );
}

export interface AuditRow {
  id: string;
  type: string;
  question: string;
  overlaps: { fact: string; lessonLine?: string | null }[];
  before?: QResult;
  after?: QResult;
  beforePending?: "wait" | "active";
  afterPending?: "wait" | "active";
}

export function QuestionAudit({ rows, showAfter = true }: { rows: AuditRow[]; showAfter?: boolean }) {
  return (
    <section className={styles.section} aria-label="Question audit">
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>Question audit</h2>
        <span className={styles.sectionNote}>{rows.length} hidden questions</span>
      </div>
      <div className={`${styles.panel} ${styles.tableWrap}`}>
        <table className={styles.auditTable}>
          <thead>
            <tr>
              <th>Question</th>
              <th className={styles.colResult}>Before</th>
              {showAfter && <th className={styles.colResult}>After</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((q) => {
              const hasAnswers = q.before?.answer !== undefined || q.after?.answer !== undefined;
              return (
                <tr key={q.id}>
                  <td>
                    <div className={styles.qMeta}>
                      <CategoryPill type={q.type} />
                      {q.overlaps.length > 0 && <span className={styles.overlapTag}>Overlap</span>}
                    </div>
                    <div className={styles.qText}>{q.question}</div>
                    {q.overlaps.map((r) => (
                      <div key={r.fact} className={styles.matchNote}>
                        Fact: {r.fact}
                        <br />
                        Lesson line: {r.lessonLine ?? "(no single line matches)"}
                      </div>
                    ))}
                    {hasAnswers && (
                      <details className={styles.details}>
                        <summary className={styles.detailsSummary}>Answers and grades</summary>
                        <div className={styles.detailsBody}>
                          <div className={styles.answerBlock}>
                            <div className={styles.answerLabel}>Before</div>
                            <div className={styles.answerText}>{q.before?.answer ?? "(none)"}</div>
                            {q.before?.reason && <div className={styles.gradeText}>Grade: {q.before.reason}</div>}
                          </div>
                          {showAfter && (
                            <div className={styles.answerBlock}>
                              <div className={styles.answerLabel}>After</div>
                              <div className={styles.answerText}>{q.after?.answer ?? "(none)"}</div>
                              {q.after?.reason && <div className={styles.gradeText}>Grade: {q.after.reason}</div>}
                            </div>
                          )}
                        </div>
                      </details>
                    )}
                  </td>
                  <td className={styles.colResult}>
                    <ResultPill result={q.before} pending={q.beforePending} />
                  </td>
                  {showAfter && (
                    <td className={styles.colResult}>
                      <ResultPill result={q.after} pending={q.afterPending} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// ── Lesson viewer and export studio ──────────────────────────────────────────

/** Code-viewer card: header bar with the file name and size on the left and actions on the right. */
export function LessonStudio({
  text,
  actions,
  label = "Lesson",
  title = "Generated lesson",
  note,
}: {
  text: string;
  actions?: ReactNode;
  label?: string;
  title?: string;
  note?: string;
}) {
  return (
    <section className={styles.section} aria-label={label}>
      <div className={styles.sectionHead}>
        <h2 className={styles.sectionTitle}>{title}</h2>
        {note && <span className={styles.sectionNote}>{note}</span>}
      </div>
      <div className={styles.panel}>
      <div className={styles.studioBar}>
        <span className={styles.studioFile}>SKILL.md · {text.length.toLocaleString("en-US")} chars</span>
        {actions && <div className={styles.studioActions}>{actions}</div>}
      </div>
      <pre className={styles.viewer} tabIndex={0}>
        {text}
      </pre>
      </div>
    </section>
  );
}
