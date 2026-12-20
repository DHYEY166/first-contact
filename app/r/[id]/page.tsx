import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createServerBackend } from "@/lib/backend";
import { RUN_ID_RE, type SavedRun } from "@/lib/saved-run";
import RunReport from "../../components/RunReport";
import { ReportHeader } from "../../components/report-parts";
import styles from "../../page.module.css";

// Anyone with the link can read this page. Keep shared reports out of search results.
export const metadata: Metadata = {
  title: "First Contact report",
  robots: { index: false, follow: false },
};

type Lookup = { run: SavedRun } | { unavailable: true } | { missing: true };

async function lookup(id: string): Promise<Lookup> {
  const backend = createServerBackend();
  if (!backend) return { unavailable: true };
  try {
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 8000));
    const { data, error } = await Promise.race([backend.rpc("get_run", { run_id: id }), timeout]);
    if (error) return { unavailable: true };
    const row = Array.isArray(data) ? data[0] : data;
    return row ? { run: row as SavedRun } : { missing: true };
  } catch {
    return { unavailable: true };
  }
}

export default async function ReportPage(props: PageProps<"/r/[id]">) {
  const { id } = await props.params;
  if (!RUN_ID_RE.test(id)) notFound();
  await connection(); // always look the run up at request time
  const result = await lookup(id);
  if ("missing" in result) notFound();

  return (
    <main className={styles.page}>
      <ReportHeader
        crumbs={[{ label: "Benchmark", href: "/" }, { label: "Report" }]}
        actions={
          <Link href="/" className={styles.linkButton}>
            Run your own test
          </Link>
        }
      />
      {"run" in result ? (
        <RunReport run={result.run} />
      ) : (
        <>
          <h1 className={styles.title}>Report unavailable</h1>
          <p className={styles.subtitle}>
            This report could not be loaded right now. Try again in a minute. The link is still valid.
          </p>
        </>
      )}
    </main>
  );
}
