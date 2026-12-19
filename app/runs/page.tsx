"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { getBackend } from "@/lib/backend";
import { SUMMARY_COLUMNS, type RunSummary } from "@/lib/saved-run";
import type { SuiteSummaryRow } from "@/lib/saved-suite";
import { useSession } from "@/lib/use-session";
import AuthBar from "../components/AuthBar";
import AuthForm from "../components/AuthForm";
import styles from "../page.module.css";
import account from "../account.module.css";

type Load = { state: "loading" } | { state: "error" } | { state: "ok"; runs: RunSummary[] };

function SuitesList() {
  const [load, setLoad] = useState<
    { state: "loading" } | { state: "error" } | { state: "ok"; suites: SuiteSummaryRow[] }
  >({ state: "loading" });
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
  if (load.state === "loading") return <p className={styles.hint}>Loading your suites…</p>;
  if (load.state === "error")
    return (
      <p className={account.formError} role="alert">
        Could not load your suites right now. Try again in a moment.
      </p>
    );
  if (load.suites.length === 0)
    return (
      <p className={styles.hint}>
        No saved suites yet. <Link href="/">Run a Docs Suite</Link> to benchmark 2 to 5 docs URLs at once.
      </p>
    );
  return (
    <ul className={account.runsList}>
      {load.suites.map((s) => (
        <li key={s.id} className={account.runItem}>
          <Link href={`/s/${s.id}`}>
            <span className={account.runUrl}>{s.name}</span>
            <span className={account.runMeta}>
              {s.items.length} URLs · {new Date(s.created_at).toISOString().slice(0, 10)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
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

  if (load.state === "loading") return <p className={styles.hint}>Loading your runs…</p>;
  if (load.state === "error")
    return (
      <p className={account.formError} role="alert">
        Could not load your runs right now. Try again in a moment.
      </p>
    );
  if (load.runs.length === 0)
    return (
      <p className={styles.hint}>
        No saved runs yet. <Link href="/">Run a test</Link>, then choose Save run.
      </p>
    );
  return (
    <ul className={account.runsList}>
      {load.runs.map((r) => (
        <li key={r.id} className={account.runItem}>
          <Link href={`/r/${r.id}`}>
            <span className={account.runUrl}>{r.docs_url}</span>
            <span className={account.runMeta}>
              {r.clean_total > 0
                ? `Clean score ${r.clean_before}/${r.clean_total} → ${r.clean_after}/${r.clean_total}`
                : "No clean score (every question overlaps)"}
              {" · "}All {r.hidden_total}: {r.before_score} → {r.after_score}
              {" · "}
              {new Date(r.created_at).toISOString().slice(0, 10)}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function RunsPage() {
  const session = useSession();
  return (
    <main className={styles.page}>
      <AuthBar current="runs" />
      <Link href="/" className={account.backLink}>
        ← Run a test
      </Link>
      <h1 className={styles.title}>My runs</h1>
      {session.status === "loading" && <p className={styles.hint}>Loading…</p>}
      {session.status === "unavailable" && (
        <p className={styles.subtitle} role="status">
          Accounts are unavailable right now because the account service can&apos;t be reached. You can still run
          tests on the home page.
        </p>
      )}
      {session.status === "out" && (
        <>
          <p className={styles.subtitle}>Sign in to see the runs you saved.</p>
          <AuthForm />
        </>
      )}
      {session.status === "in" && (
        <>
          <h2 className={styles.samplesTitle} style={{ marginTop: "1.5rem" }}>Docs suites</h2>
          <SuitesList />
          <h2 className={styles.samplesTitle} style={{ marginTop: "1.5rem" }}>Single runs</h2>
          <RunsList />
        </>
      )}
    </main>
  );
}
