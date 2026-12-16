"use client";
import Link from "next/link";
import { getBackend } from "@/lib/backend";
import { notifySessionChanged, useSession } from "@/lib/use-session";
import styles from "../page.module.css";
import account from "../account.module.css";

/** Top-right account links. Renders nothing useful when the backend is unavailable. */
export default function AuthBar({ current }: { current?: "runs" }) {
  const session = useSession();
  const signOut = async () => {
    try {
      await getBackend()?.auth.signOut();
    } catch {
      // Even if the call fails, refresh below re-reads the real state.
    }
    notifySessionChanged();
  };
  return (
    <nav className={account.authBar} aria-label="Account">
      {session.status === "in" && (
        <>
          <span>{session.email}</span>
          {current !== "runs" && <Link href="/runs">My runs</Link>}
          <button type="button" className={styles.linkButton} onClick={signOut}>
            Sign out
          </button>
        </>
      )}
      {session.status === "out" && current !== "runs" && <Link href="/runs">Sign in</Link>}
    </nav>
  );
}
