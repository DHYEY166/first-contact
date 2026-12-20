import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createServerBackend } from "@/lib/backend";
import { resolveCuratedModel, formatCostUsd } from "@/lib/cost.mjs";
import { BYOK_PROVIDER_LABELS, isByokProvider } from "@/lib/byok.mjs";
import { readReportMeta, RUN_ID_RE, type SavedRun } from "@/lib/saved-run";
import type { SavedSuite } from "@/lib/saved-suite";
import { computeSuiteSummary, type SuiteItem } from "@/lib/suite.mjs";
import { trendClass } from "@/lib/trend";
import SuiteExportBar from "../../components/SuiteExportBar";
import styles from "../../page.module.css";
import account from "../../account.module.css";

// Anyone with the link can read this page. Keep shared reports out of search results.
export const metadata: Metadata = {
  title: "First Contact suite report",
  robots: { index: false, follow: false },
};

type Backend = NonNullable<ReturnType<typeof createServerBackend>>;
type Lookup = { suite: SavedSuite; items: SuiteItem[] } | { unavailable: true } | { missing: true };

const withTimeout = <T,>(p: PromiseLike<T>) =>
  Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 8000))]);

async function getRun(backend: Backend, id: string): Promise<SavedRun | null> {
  const { data, error } = await withTimeout(backend.rpc("get_run", { run_id: id }));
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  return (row as SavedRun | undefined) ?? null;
}

async function lookup(id: string): Promise<Lookup> {
  const backend = createServerBackend();
  if (!backend) return { unavailable: true };
  try {
    const { data, error } = await withTimeout(backend.rpc("get_suite", { suite_id: id }));
    if (error) return { unavailable: true };
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) return { missing: true };
    const suite = row as SavedSuite;
    const items = await Promise.all(
      suite.items.map(async (it): Promise<SuiteItem> => {
        if (it.status !== "ok" || !it.runId || !RUN_ID_RE.test(it.runId)) {
          return { url: it.url, runId: it.runId, status: "error", error: it.error || "Failed" };
        }
        const run = await getRun(backend, it.runId);
        if (!run) return { url: it.url, runId: it.runId, status: "error", error: "This run is no longer available." };
        const cost = readReportMeta(run.before_results).runCost?.costUsd;
        return {
          url: it.url,
          runId: it.runId,
          status: "ok",
          lesson: run.lesson,
          cleanBefore: run.clean_before,
          cleanAfter: run.clean_after,
          cleanTotal: run.clean_total,
          allBefore: run.before_score,
          allAfter: run.after_score,
          allTotal: run.hidden_total,
          overlapCount: run.overlap_count,
          costUsd: typeof cost === "number" ? cost : null,
        };
      })
    );
    return { suite, items };
  } catch {
    return { unavailable: true };
  }
}

function modelLabel(agentModel: string | null): string {
  if (!agentModel) return "unknown";
  const curated = resolveCuratedModel(agentModel);
  if (curated) return curated.label;
  const [provider, ...rest] = agentModel.split("/");
  return isByokProvider(provider) ? `${BYOK_PROVIDER_LABELS[provider]} · ${rest.join("/")}` : agentModel;
}

export default async function SuitePage(props: PageProps<"/s/[id]">) {
  const { id } = await props.params;
  if (!RUN_ID_RE.test(id)) notFound();
  await connection(); // always look the suite up at request time
  const result = await lookup(id);
  if ("missing" in result) notFound();
  if ("unavailable" in result) {
    return (
      <main className={styles.page}>
        <Link href="/" className={account.backLink}>
          ← Run another test
        </Link>
        <h1 className={styles.title}>Report unavailable</h1>
        <p className={styles.subtitle}>
          This report could not be loaded right now. Try again in a minute. The link is still valid.
        </p>
      </main>
    );
  }
  const { suite, items } = result;
  const s = computeSuiteSummary(items);
  const createdAt = new Date(suite.created_at).toISOString();
  return (
    <main className={styles.page}>
      <Link href="/" className={account.backLink}>
        ← Run another test
      </Link>
      <h1 className={styles.title}>{suite.name}</h1>
      <p className={account.reportMeta}>
        Docs suite · saved {createdAt.slice(0, 10)} · {modelLabel(suite.agent_model)} · {s.succeededCount} of{" "}
        {items.length} URLs succeeded
      </p>

      <section className={`${styles.card} ${styles.score}`} aria-label="Suite score">
        <div className={styles.scoreLabel}>Clean score across {s.succeededCount} succeeded URLs</div>
        {s.cleanTotal > 0 ? (
          <>
            <div className={styles.scoreRow}>
              <span className={`${styles.scoreNum} ${styles.scoreBefore}`}>
                {s.cleanBefore}/{s.cleanTotal}
              </span>
              <span className={styles.scoreArrow} aria-label="to">
                →
              </span>
              <span className={`${styles.scoreNum} ${styles[trendClass(s.cleanBefore, s.cleanAfter)]}`}>
                {s.cleanAfter}/{s.cleanTotal}
              </span>
            </div>
            <div className={styles.scoreNote}>before the lessons → after the lessons</div>
          </>
        ) : (
          <div className={styles.scoreNote}>Every hidden question overlaps with a lesson, so there is no clean score.</div>
        )}
        <div className={styles.fullScore}>
          All {s.allTotal} hidden questions: {s.allBefore}/{s.allTotal} → {s.allAfter}/{s.allTotal}
        </div>
        <div className={styles.fullScore}>
          Total run cost:{" "}
          {s.totalCostUsd === null ? "Billed to the runner's own API key (BYOK)" : formatCostUsd(s.totalCostUsd)}
        </div>
      </section>

      <section className={styles.card} aria-label="Per-URL results">
        <div className={styles.cardTitle}>Results by URL</div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>URL</th>
                <th className={`${styles.colResult} ${styles.nowrap}`}>Clean score</th>
                <th className={`${styles.colResult} ${styles.nowrap}`}>Overlap</th>
                <th className={`${styles.colResult} ${styles.nowrap}`}>Cost</th>
                <th className={styles.nowrap}>Report</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.url}>
                  <td className={styles.suiteLink}>{i.url}</td>
                  {i.status === "ok" ? (
                    <>
                      <td className={`${styles.colResult} ${styles.nowrap}`}>
                        {(i.cleanTotal ?? 0) > 0 ? (
                          <>
                            {i.cleanBefore}/{i.cleanTotal} →{" "}
                            <span className={styles[trendClass(i.cleanBefore, i.cleanAfter)]}>
                              {i.cleanAfter}/{i.cleanTotal}
                            </span>
                          </>
                        ) : (
                          "n/a"
                        )}
                      </td>
                      <td className={`${styles.colResult} ${styles.nowrap}`}>{i.overlapCount}</td>
                      <td className={`${styles.colResult} ${styles.nowrap}`}>
                        {typeof i.costUsd === "number" ? formatCostUsd(i.costUsd) : "–"}
                      </td>
                      <td className={styles.nowrap}>
                        <Link href={`/r/${i.runId}`}>View full report</Link>
                      </td>
                    </>
                  ) : (
                    <td colSpan={4} className={styles.suiteError}>
                      Failed: {i.error}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {s.succeededCount > 0 && (
        <section className={styles.card} aria-label="Combined exports">
          <div className={styles.cardTitle}>Combined exports</div>
          <SuiteExportBar suite={{ id: suite.id, name: suite.name, agentModel: suite.agent_model, createdAt, items }} />
        </section>
      )}

    </main>
  );
}
