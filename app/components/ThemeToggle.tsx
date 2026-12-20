"use client";
import styles from "./ThemeToggle.module.css";

/** Flips data-theme on <html> and remembers the choice. Both icons render and CSS shows the right one, so there is no hydration mismatch. */
export default function ThemeToggle() {
  const toggle = () => {
    const root = document.documentElement;
    const next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
    root.setAttribute("data-theme", next);
    try {
      localStorage.setItem("fc-theme", next);
    } catch {
      // Private mode or blocked storage: the choice just lasts for this page view.
    }
  };
  return (
    <button type="button" className={styles.toggle} onClick={toggle} aria-label="Toggle light and dark theme" title="Toggle theme">
      <svg className={styles.sun} width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden>
        <circle cx="8" cy="8" r="3" />
        <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" />
      </svg>
      <svg className={styles.moon} width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M13.5 9.6A5.7 5.7 0 0 1 6.4 2.5a5.7 5.7 0 1 0 7.1 7.1Z" />
      </svg>
    </button>
  );
}
