"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { getBackend } from "@/lib/backend";
import { useSession } from "@/lib/use-session";
import {
  buildInsert,
  clearPendingRun,
  newRunId,
  stashPendingRun,
  type RunData,
} from "@/lib/saved-run";
import AuthForm from "./AuthForm";
import styles from "../page.module.css";
import account from "../account.module.css";

/**
 * Save box for a finished run. The run is also kept in sessionStorage so it survives signing in,
 * a reload, or a visit to /runs. Every failure leaves the results on screen.
 */
export default function SaveRun({ data }: { data: RunData }) {
  const session = useSession();
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const idRef = useRef<string | null>(null);

  useEffect(() => {
    if (!savedId) stashPendingRun(data);
  }, [data, savedId]);

  const save = async () => {
    const backend = getBackend();
    if (!backend) {
      setError("Saving is unavailable right now.");
      return;
    }
    // Reuse the id on retry so a request that actually succeeded is not saved twice.
    idRef.current ??= newRunId();
    const id = idRef.current;
    const row = buildInsert(data, id);
    if (!row) {
      setError("This run is not finished, so it cannot be saved yet.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const { error: err } = await backend.from("runs").insert(row);
      if (err) {
        // 409 on a retry means the first attempt landed: confirm by reading the row back.
        const code = (err as { code?: string }).code;
        if (code === "WRITE_CONFLICT") {
          const { data: found } = await backend.from("runs").select("id").eq("id", id).maybeSingle();
          if (found) {
            clearPendingRun();
            setSavedId(id);
            return;
          }
          idRef.current = null;
          setError("Could not save this run. Try again.");
          return;
        }
        const status = (err as { status?: number }).status;
        setError(
          status === 401 || status === 403
            ? "Your session expired. Sign in again to save."
            : "Could not save right now. Your results are still here. Try again in a moment."
        );
        return;
      }
      clearPendingRun();
      setSavedId(id);
    } catch {
      setError("Can't reach the server to save. Your results are still here. Try again in a moment.");
    } finally {
      setSaving(false);
    }
  };

  const link = savedId ? `${window.location.origin}/r/${savedId}` : "";
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The link is selectable on screen as a fallback.
    }
  };

  if (session.status === "loading") return null;

  return (
    <section className={`${styles.card} ${account.saveBox}`} aria-label="Save this run">
      <div className={styles.cardTitle}>Save this run</div>
      {session.status === "unavailable" && (
        <p className={account.saveNote} role="status">
          Saving is unavailable right now because the account service can&apos;t be reached. Your results are
          still on this page.
        </p>
      )}
      {session.status === "out" && (
        <>
          <p className={account.saveNote}>
            Sign in to save this run and get a link anyone can open. Your finished run is kept in this tab, so
            it will still be here after you sign in.
          </p>
          <AuthForm />
        </>
      )}
      {session.status === "in" && !savedId && (
        <>
          <p className={account.saveNote}>
            Saves the docs URL, questions, answers, grades, lesson and scores. Anyone with the link can read the
            report without signing in.
          </p>
          <div>
            <button type="button" className={styles.button} onClick={save} disabled={saving}>
              {saving ? "Saving…" : "Save run"}
            </button>
          </div>
          {error && (
            <p role="alert" className={account.formError}>
              {error}
            </p>
          )}
        </>
      )}
      {session.status === "in" && savedId && (
        <div className={account.saveLink} role="status">
          <span>Saved.</span>
          <Link href={`/r/${savedId}`}>{link}</Link>
          <button type="button" className={styles.linkButton} onClick={copy}>
            {copied ? "Copied" : "Copy link"}
          </button>
          <Link href="/runs">My runs</Link>
        </div>
      )}
    </section>
  );
}
