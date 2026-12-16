"use client";
import { useState } from "react";
import { getBackend } from "@/lib/backend";
import { notifySessionChanged } from "@/lib/use-session";
import styles from "../page.module.css";
import account from "../account.module.css";

const MESSAGES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Wrong email or password.",
  USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "That email already has an account. Use Sign in instead.",
  PASSWORD_TOO_SHORT: "Use a password of at least 8 characters.",
};

/** Email and password sign-in or sign-up. Calls onDone after the session exists. */
export default function AuthForm({ onDone }: { onDone?: () => void }) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const backend = getBackend();
    if (!backend) {
      setError("Accounts are unavailable right now. You can still run tests.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res =
        mode === "signin"
          ? await backend.auth.signIn.email({ email: email.trim(), password })
          : await backend.auth.signUp.email({
              email: email.trim(),
              password,
              name: email.trim().split("@")[0] || "user",
            });
      if (res.error) {
        const err = res.error as { code?: string; status?: number; message?: string };
        const down = err.status === 0 || (typeof err.status === "number" && err.status >= 500);
        setError(
          down
            ? "Can't reach the account service right now. Try again later. You can still run tests."
            : (err.code && MESSAGES[err.code]) || err.message || "Could not sign in."
        );
        return;
      }
      setPassword("");
      notifySessionChanged();
      onDone?.();
    } catch {
      setError("Can't reach the account service right now. Try again later. You can still run tests.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={account.authForm} onSubmit={submit}>
      <label className={account.field}>
        <span>Email</span>
        <input
          className={styles.input}
          type="email"
          autoComplete="email"
          required
          value={email}
          disabled={busy}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label className={account.field}>
        <span>Password {mode === "signup" && "(8 or more characters)"}</span>
        <input
          className={styles.input}
          type="password"
          autoComplete={mode === "signin" ? "current-password" : "new-password"}
          required
          minLength={mode === "signup" ? 8 : undefined}
          value={password}
          disabled={busy}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className={account.formError}>
          {error}
        </p>
      )}
      <div className={account.formActions}>
        <button className={styles.button} type="submit" disabled={busy || !email || !password}>
          {busy ? "Working…" : mode === "signin" ? "Sign in" : "Create account"}
        </button>
        <button
          type="button"
          className={styles.linkButton}
          disabled={busy}
          onClick={() => {
            setMode(mode === "signin" ? "signup" : "signin");
            setError("");
          }}
        >
          {mode === "signin" ? "Create an account" : "I already have an account"}
        </button>
      </div>
    </form>
  );
}
