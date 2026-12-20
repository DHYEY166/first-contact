import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createServerBackend } from "@/lib/backend";
import { resolveCuratedModel, formatCostUsd } from "@/lib/cost.mjs";
import { BYOK_PROVIDER_LABELS, isByokProvider } from "@/lib/byok.mjs";
import { readReportMeta, RUN_ID_RE, type SavedRun } from "@/lib/saved-run";
import type { SavedSuite } from "@/lib/saved-suite";
import { buildCombinedSkillMd, computeSuiteSummary, type SuiteItem } from "@/lib/suite.mjs";
import { trendClass } from "@/lib/trend";
import SuiteExportBar from "../../components/SuiteExportBar";
import { KpiGrid, LessonStudio, ReportHeader } from "../../components/report-parts";
import styles from "../../page.module.css";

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
        <ReportHeader crumbs={[{ label: "Benchmark", href: "/" }, { label: "Suite report" }]} />
        <h1 className={styles.reportTitle}>Report unavailable</h1>
        <p className={styles.reportMeta}>
          This report could not be loaded right now. Try again in a minute. The link is still valid.
        </p>
      </main>
    );
  }
  const { suite, items } = result;
  const s = computeSuiteSummary(items);
  const createdAt = new Date(suite.created_at).toISOString();
  const overlapTotal = items.reduce((t, i) => t + (i.status === "ok" ? (i.overlapCount ?? 0) : 0), 0);
  const exportData = { id: suite.id, name: suite.name, agentModel: suite.agent_model, createdAt, items };
  return (
    <main className={styles.page}>
      <ReportHeader
        crumbs={[{ label: "Benchmark", href: "/" }, { label: "Suite report" }]}
        actions={
          <Link href="/" className={styles.linkButton}>
            Run another test
          </Link>
        }
      />
      <h1 className={styles.reportTitle}>{suite.name}</h1>
      <p className={styles.reportMeta}>
        Docs suite · saved {createdAt.slice(0, 10)} · {s.succeededCount} of {items.length} URLs succeeded
      </p>
      <KpiGrid
        plural
        clean={{ before: s.cleanBefore, after: s.cleanAfter, total: s.cleanTotal }}
        all={{ before: s.allBefore, after: s.allAfter, total: s.allTotal }}
        overlapCount={overlapTotal}
        model={modelLabel(suite.agent_model)}
        cost={s.totalCostUsd === null ? "Custom rate" : formatCostUsd(s.totalCostUsd)}
        costSub={s.totalCostUsd === null ? "Billed to the runner's own API key" : "Total run cost"}
      />
      <section className={styles.section} aria-label="Per-URL results">
        <div className={styles.sectionHead}>
          <h2 className={styles.sectionTitle}>Results by URL</h2>
          <span className={styles.sectionNote}>{items.length} URLs</span>
        </div>
        <div className={`${styles.panel} ${styles.tableWrap}`}>
          <table className={styles.auditTable}>
            <thead>
              <tr>
                <th>URL</th>
                <th className={`${styles.colWide} ${styles.nowrap}`}>Clean score</th>
                <th className={`${styles.colWide} ${styles.nowrap}`}>Overlap</th>
                <th className={`${styles.colWide} ${styles.nowrap}`}>Cost</th>
                <th className={`${styles.colWide} ${styles.nowrap}`}>Report</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.url}>
                  <td className={`${styles.suiteLink} ${styles.mono}`}>{i.url}</td>
                  {i.status === "ok" ? (
                    <>
                      <td className={`${styles.colWide} ${styles.nowrap} ${styles.num}`}>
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
                      <td className={`${styles.colWide} ${styles.nowrap} ${styles.num}`}>{i.overlapCount}</td>
                      <td className={`${styles.colWide} ${styles.nowrap} ${styles.num}`}>
                        {typeof i.costUsd === "number" ? formatCostUsd(i.costUsd) : "–"}
                      </td>
                      <td className={`${styles.colWide} ${styles.nowrap}`}>
                        <Link href={`/r/${i.runId}`} className={styles.textLink}>
                          View report
                        </Link>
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
        <LessonStudio
          label="Combined exports"
          title="Export Studio"
          note="Combined output for every URL that succeeded"
          text={buildCombinedSkillMd(exportData)}
          actions={<SuiteExportBar suite={exportData} />}
        />
      )}
    </main>
  );
}
