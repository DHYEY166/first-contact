"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { getBackend } from "@/lib/backend";
import { notifySessionChanged, useSession } from "@/lib/use-session";
import ThemeToggle from "./ThemeToggle";
import styles from "./TopNav.module.css";

function LogoMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden>
      <circle cx="9" cy="11" r="6" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="18" cy="11" r="2.4" fill="currentColor" />
    </svg>
  );
}

/** Sticky site header: brand, page links, theme toggle and account controls. */
export default function TopNav() {
  const pathname = usePathname();
  const session = useSession();

  const signOut = async () => {
    try {
      await getBackend()?.auth.signOut();
    } catch {
      // Even if the call fails, the refresh below re-reads the real state.
    }
    notifySessionChanged();
  };

  const link = (href: string, label: string, active: boolean) => (
    <Link href={href} className={`${styles.link} ${active ? styles.linkActive : ""}`} aria-current={active ? "page" : undefined}>
      {label}
    </Link>
  );

  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <Link href="/" className={styles.brand} aria-label="First Contact home">
          <LogoMark />
          <span className={styles.wordmark}>First Contact</span>
          <span className={styles.badge}>DOCS BENCHMARK</span>
        </Link>
        <nav className={styles.nav} aria-label="Main">
          {link("/", "Benchmark", pathname === "/")}
          {session.status === "in" && link("/runs", "My runs", pathname === "/runs")}
          <ThemeToggle />
          {session.status === "in" && (
            <>
              <span className={styles.email} title={session.email}>
                {session.email}
              </span>
              <button type="button" className={styles.account} onClick={signOut}>
                Sign out
              </button>
            </>
          )}
          {(session.status === "out" || session.status === "unavailable") && (
            <Link href="/runs" className={styles.account}>
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
