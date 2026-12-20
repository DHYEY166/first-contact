"use client";
import Link from "next/link";
import { useRef, useState, type ReactNode } from "react";
import type { ByokInfo } from "@/lib/byok.mjs";
import type { ModelKey } from "@/lib/cost.mjs";
import { ApiError } from "@/lib/client-api";
import { useSession } from "@/lib/use-session";
import { MAX_SUITE_URLS, MIN_SUITE_URLS, parseSuiteUrls } from "@/lib/suite.mjs";
import type { SuiteStoredItem } from "@/lib/saved-suite";
import { CancelledError, runDocsUrl, saveSuite, STEP_LABELS, type SuiteStep } from "@/lib/suite-run";
import AuthForm from "./AuthForm";
import { trendClass } from "@/lib/trend";
import styles from "../page.module.css";
import account from "../account.module.css";

type RowState = "queued" | "running" | "done" | "failed" | "cancelled";
interface Row {
  url: string;
  state: RowState;
  step?: SuiteStep;
  score?: string;
  trend?: "trendUp" | "trendDown" | "trendFlat";
  runId?: string;
  error?: string;
}

/** Docs Suite form and live progress. The parent supplies the model picker as children and the model choice as props. */
export default function SuiteRunner({
  children,
  agentModel,
  resolveByok,
  apiKey,
  onRunningChange,
  onRunFinished,
}: {
  children: ReactNode;
  agentModel: ModelKey;
  /** The BYOK choice, or null for a hosted run. An error string means the BYOK inputs are not usable yet. */
  resolveByok: () => { byok: ByokInfo | null; error?: string };
  apiKey: string;
  onRunningChange: (running: boolean) => void;
  onRunFinished: () => void;
}) {
  const session = useSession();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [running, setRunning] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [suiteId, setSuiteId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState("");
  const [cancelled, setCancelled] = useState(false);
  const cancelRef = useRef(false);
  const pendingSave = useRef<{ name: string; agentModel: string; items: SuiteStoredItem[] } | null>(null);

  const setRunningBoth = (v: boolean) => {
    setRunning(v);
    onRunningChange(v);
  };
  const patchRow = (i: number, p: Partial<Row>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

  const trySave = async () => {
    const args = pendingSave.current;
    if (!args) return;
    setSaveError("");
    try {
      setSuiteId(await saveSuite(args));
      pendingSave.current = null;
    } catch (err) {
      setSaveError(`${(err as Error).message} Your individual runs are saved on My runs.`);
    }
  };

  const start = async () => {
    if (running) return;
    const { urls, error } = parseSuiteUrls(text);
    if (error) return setFormError(error);
    const { byok, error: byokError } = resolveByok();
    if (byokError) return setFormError(byokError);
    setFormError("");
    if (!byok) {
      // Each hosted URL takes one run from the daily quota, so check before starting anything.
      try {
        const resp = await fetch("/api/quota", { cache: "no-store" });
        if (resp.ok) {
          const q = (await resp.json()) as { remaining: number };
          if (q.remaining < urls.length) {
            return setFormError(
              `You have ${q.remaining} hosted ${q.remaining === 1 ? "run" : "runs"} left today, and this suite needs ${urls.length}. Use fewer URLs or switch to Bring your own key.`
            );
          }
        }
      } catch {
        // The quota check is a courtesy. The server still enforces the limit on every run.
      }
    }
    cancelRef.current = false;
    setCancelled(false);
    setSuiteId(null);
    setSaveError("");
    pendingSave.current = null;
    setRows(urls.map((url) => ({ url, state: "queued" })));
    setRunningBoth(true);

    const items: SuiteStoredItem[] = [];
    for (let i = 0; i < urls.length; i++) {
      if (cancelRef.current) break;
      patchRow(i, { state: "running", step: "tests" });
      try {
        const r = await runDocsUrl(
          urls[i],
          { agentModel, byok: byok ?? undefined, apiKey },
          {
            onStep: (step) => patchRow(i, { step }),
            onNotice: setNotice,
            isCancelled: () => cancelRef.current,
          }
        );
        patchRow(i, {
          state: "done",
          runId: r.runId,
          trend: trendClass(r.cleanBefore, r.cleanAfter),
          score: r.cleanTotal > 0 ? `${r.cleanBefore}/${r.cleanTotal} → ${r.cleanAfter}/${r.cleanTotal}` : "no clean score",
        });
        items.push({ url: urls[i], runId: r.runId, status: "ok", error: null });
      } catch (err) {
        if (err instanceof CancelledError) {
          patchRow(i, { state: "cancelled" });
          break;
        }
        const message = (err as ApiError).message || "Unknown error";
        patchRow(i, { state: "failed", error: message });
        items.push({ url: urls[i], runId: null, status: "error", error: message });
      }
    }
    setNotice("");
    setRunningBoth(false);
    onRunFinished();
    setRows((rs) => rs.map((r) => (r.state === "queued" ? { ...r, state: "cancelled" } : r)));
    if (cancelRef.current) {
      setCancelled(true);
      return;
    }
    if (!items.some((i) => i.status === "ok")) {
      setSaveError("No URL succeeded, so no suite was saved.");
      return;
    }
    const hosts = urls.map((u) => new URL(u).hostname.replace(/^www\./i, ""));
    pendingSave.current = {
      name: (title.trim() || `Docs suite: ${[...new Set(hosts)].join(", ")}`).slice(0, 120),
      agentModel: byok ? `${byok.provider}/${byok.modelId}` : agentModel,
      items,
    };
    await trySave();
  };

  const cancel = () => {
    cancelRef.current = true;
    setNotice("Cancelling after the current request…");
  };

  if (session.status === "loading") return <p className={styles.hint}>Loading…</p>;
  if (session.status !== "in") {
    return (
      <section className={`${styles.card} ${account.saveBox}`} aria-label="Docs Suite sign-in">
        {session.status === "out" ? (
          <>
            <p className={account.saveNote} role="status">
              Docs Suite requires signing in, because a suite is saved to your account and shared as one report.
              Single URL tests still work without an account.
            </p>
            <AuthForm />
          </>
        ) : (
          <p className={account.saveNote} role="status">
            Docs Suite is unavailable right now because the account service can&apos;t be reached.
          </p>
        )}
      </section>
    );
  }

  return (
    <>
      <form
        className={styles.suiteForm}
        onSubmit={(e) => {
          e.preventDefault();
          void start();
        }}
      >
        <input
          className={styles.input}
          type="text"
          aria-label="Suite title (optional)"
          maxLength={120}
          placeholder="e.g. Better Auth getting started"
          value={title}
          disabled={running}
          onChange={(e) => setTitle(e.target.value)}
        />
        <div className={styles.suiteInputRow}>
          <textarea
            className={`${styles.input} ${styles.suiteUrls}`}
            aria-label={`Docs URLs, ${MIN_SUITE_URLS} to ${MAX_SUITE_URLS}, one per line`}
            aria-invalid={formError ? true : undefined}
            rows={5}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder={"https://docs.example.com/getting-started\nhttps://docs.example.com/api\n(2 to 5 URLs, one per line)"}
            value={text}
            disabled={running}
            onChange={(e) => {
              setText(e.target.value);
              setFormError("");
            }}
          />
          <div className={styles.suiteActions}>
            <button className={styles.button} type="submit" disabled={running || !text.trim()}>
              {running ? "Running…" : "Run suite"}
            </button>
            {running && (
              <button type="button" className={styles.linkButton} onClick={cancel}>
                Cancel
              </button>
            )}
          </div>
        </div>
        {children}
      </form>
      {formError && (
        <p className={styles.hint} role="alert" style={{ color: "var(--fail)" }}>
          {formError}
        </p>
      )}
      {notice && (
        <div className={styles.notice} role="status">
          {notice}
        </div>
      )}
      {rows.length > 0 && (
        <section className={styles.card} aria-label="Suite progress">
          <div className={styles.cardTitle}>Suite progress</div>
          <ol className={styles.suiteRows}>
            {rows.map((r) => (
              <li key={r.url} className={styles.suiteRow}>
                <span className={styles.suiteRowUrl}>{r.url}</span>
                <span
                  className={styles.suiteRowState}
                  style={r.state === "failed" ? { color: "var(--fail)" } : undefined}
                >
                  {r.state === "queued" && "Queued"}
                  {r.state === "running" && (r.step ? STEP_LABELS[r.step] : "Starting") + "…"}
                  {r.state === "done" &&
                    (r.trend && r.score?.includes("→") ? (
                      <>
                        Done · clean {r.score.split(" → ")[0]} →{" "}
                        <span className={styles[r.trend]}>{r.score.split(" → ")[1]}</span>
                      </>
                    ) : (
                      `Done · clean ${r.score}`
                    ))}
                  {r.state === "failed" && `Failed: ${r.error}`}
                  {r.state === "cancelled" && "Not run"}
                </span>
              </li>
            ))}
          </ol>
          {cancelled && (
            <p className={styles.hint} role="status">
              Cancelled. No suite was saved. URLs that finished are saved on <Link href="/runs">My runs</Link>.
            </p>
          )}
          {saveError && (
            <p className={account.formError} role="alert">
              {saveError}
              {pendingSave.current && (
                <>
                  {" "}
                  <button type="button" className={styles.linkButton} onClick={() => void trySave()}>
                    Retry saving suite
                  </button>
                </>
              )}
            </p>
          )}
          {suiteId && (
            <div className={account.saveLink} role="status">
              <span>Suite saved.</span>
              <Link href={`/s/${suiteId}`}>View the suite report</Link>
            </div>
          )}
        </section>
      )}
    </>
  );
}
