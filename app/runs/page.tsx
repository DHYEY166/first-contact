"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getBackend } from "@/lib/backend";
import { SUMMARY_COLUMNS, type RunSummary } from "@/lib/saved-run";
import type { SuiteSummaryRow } from "@/lib/saved-suite";
import { useSession } from "@/lib/use-session";
import AuthForm from "../components/AuthForm";
import { DeltaBadge } from "../components/report-parts";
import styles from "../page.module.css";
import account from "../account.module.css";

type Load = { state: "loading" } | { state: "error" } | { state: "ok"; runs: RunSummary[] };

const day = (iso: string) => new Date(iso).toISOString().slice(0, 10);

function SuitesList() {
  const [load, setLoad] = useState<
    { state: "loading" } | { state: "error" } | { state: "ok"; suites: SuiteSummaryRow[] }
  >({ state: "loading" });
  const [confirming, setConfirming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch("/api/suites", { cache: "no-store" });
        if (!resp.ok) throw new Error("failed");
        const body = (await resp.json()) as { suites: SuiteSummaryRow[] };
        if (!cancelled) setLoad({ state: "ok", suites: body.suites });
      } catch {
        if (!cancelled) setLoad({ state: "error" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Row level security only lets the owner delete a suite. The individual runs inside it stay saved.
  const remove = async (id: string) => {
    setDeleting(id);
    setDeleteError("");
    try {
      const backend = getBackend();
      if (!backend) throw new Error("unavailable");
      const { error } = await backend.from("suites").delete().eq("id", id);
      if (error) throw error;
      setLoad((cur) => (cur.state === "ok" ? { state: "ok", suites: cur.suites.filter((s) => s.id !== id) } : cur));
    } catch {
      setDeleteError("Could not delete that suite. Try again in a moment.");
    } finally {
      setDeleting(null);
      setConfirming(null);
    }
  };

  if (load.state === "loading") return <p className={styles.emptyState}>Loading your suites…</p>;
  if (load.state === "error")
    return (
      <p className={account.formError} role="alert">
        Could not load your suites right now. Try again in a moment.
      </p>
    );
  if (load.suites.length === 0)
    return (
      <p className={styles.emptyState}>
        No saved suites yet. <Link href="/" className={styles.textLink}>Run a Docs Suite</Link> to benchmark 2 to 5 docs URLs at once.
      </p>
    );
  return (
    <>
      <ul className={`${styles.panel} ${account.runsList}`}>
        {load.suites.map((s) => (
          <li key={s.id} className={account.runItem}>
            <Link href={`/s/${s.id}`} className={account.runLink}>
              <span className={account.runUrl}>{s.name}</span>
              <span className={account.runMeta}>{day(s.created_at)}</span>
            </Link>
            <span className={account.badge}>{s.items.length} URLs</span>
            {confirming === s.id ? (
              <span className={account.confirm}>
                <button type="button" className={account.danger} disabled={deleting === s.id} onClick={() => void remove(s.id)}>
                  {deleting === s.id ? "Deleting…" : "Confirm delete"}
                </button>
                <button type="button" className={account.ghost} disabled={deleting === s.id} onClick={() => setConfirming(null)}>
                  Cancel
                </button>
              </span>
            ) : (
              <button
                type="button"
                className={account.ghost}
                aria-label={`Delete suite ${s.name}`}
                onClick={() => {
                  setDeleteError("");
                  setConfirming(s.id);
                }}
              >
                Delete
              </button>
            )}
          </li>
        ))}
      </ul>
      {deleteError && (
        <p className={account.formError} role="alert">
          {deleteError}
        </p>
      )}
    </>
  );
}

function RunsList() {
  const [load, setLoad] = useState<Load>({ state: "loading" });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const backend = getBackend();
        if (!backend) throw new Error("unavailable");
        const { data, error } = await backend
          .from("runs")
          .select(SUMMARY_COLUMNS)
          .order("created_at", { ascending: false })
          .limit(100);
        if (error) throw error;
        if (!cancelled) setLoad({ state: "ok", runs: (data ?? []) as RunSummary[] });
      } catch {
        if (!cancelled) setLoad({ state: "error" });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  if (load.state === "loading") return <p className={styles.emptyState}>Loading your runs…</p>;
  if (load.state === "error")
    return (
      <p className={account.formError} role="alert">
        Could not load your runs right now. Try again in a moment.
      </p>
    );
  if (load.runs.length === 0)
    return (
      <p className={styles.emptyState}>
        No saved runs yet. <Link href="/" className={styles.textLink}>Run a test</Link>, then choose Save run.
      </p>
    );
  return (
    <ul className={`${styles.panel} ${account.runsList}`}>
      {load.runs.map((r) => (
        <li key={r.id} className={account.runItem}>
          <Link href={`/r/${r.id}`} className={account.runLink}>
            <span className={`${account.runUrl} ${styles.mono}`}>{r.docs_url}</span>
            <span className={account.runMeta}>
              {day(r.created_at)} · All {r.hidden_total}: {r.before_score} → {r.after_score}
              {r.overlap_count > 0 ? ` · ${r.overlap_count} overlap` : ""}
            </span>
          </Link>
          {r.clean_total > 0 ? (
            <span className={account.scoreBadge}>
              <span className={styles.num}>
                {r.clean_before}/{r.clean_total} → {r.clean_after}/{r.clean_total}
              </span>
              <DeltaBadge before={r.clean_before} after={r.clean_after} />
            </span>
          ) : (
            <span className={account.badge}>No clean score</span>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function RunsPage() {
  const session = useSession();
  return (
    <main className={styles.page}>
      <h1 className={styles.reportTitle}>My runs</h1>
      <p className={styles.reportMeta}>Saved single-URL runs and Docs suites for your account.</p>
      {session.status === "loading" && <p className={styles.emptyState}>Loading…</p>}
      {session.status === "unavailable" && (
        <p className={styles.reportMeta} role="status">
          Accounts are unavailable right now because the account service can&apos;t be reached. You can still run
          tests on the home page.
        </p>
      )}
      {session.status === "out" && (
        <section className={`${styles.panel} ${styles.panelPad} ${account.signInPanel}`}>
          <p className={styles.reportMeta}>Sign in to see the runs you saved.</p>
          <AuthForm />
        </section>
      )}
      {session.status === "in" && (
        <>
          <section className={styles.section} aria-label="Docs suites">
            <div className={styles.sectionHead}>
              <h2 className={styles.sectionTitle}>Docs suites</h2>
            </div>
            <SuitesList />
          </section>
          <section className={styles.section} aria-label="Single-URL runs">
            <div className={styles.sectionHead}>
              <h2 className={styles.sectionTitle}>Single-URL runs</h2>
              <span className={styles.sectionNote}>Saved runs are read-only</span>
            </div>
            <RunsList />
          </section>
        </>
      )}
    </main>
  );
}
