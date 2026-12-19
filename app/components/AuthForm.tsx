"use client";
import { useEffect, useState } from "react";
import { getBackend } from "@/lib/backend";
import { checkPassword, isStrongPassword } from "@/lib/password-rules.mjs";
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
  const [notice, setNotice] = useState("");
  const [needsVerify, setNeedsVerify] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const rules = checkPassword(password);
  const strong = isStrongPassword(password);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const callbackURL = () => window.location.origin + "/runs";

  const resend = async () => {
    const backend = getBackend();
    if (!backend || cooldown > 0) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await backend.auth.resendVerificationEmail({ email: email.trim(), callbackURL: callbackURL() });
      if (res.error) {
        const err = res.error as { status?: number; message?: string };
        if (err.status === 429) {
          setCooldown(60);
          setError("A verification email was sent recently. Wait a minute before requesting another.");
        } else {
          setError(err.message || "Could not resend the verification email.");
        }
        return;
      }
      setCooldown(60);
      setNotice("Verification email sent. Check your inbox and spam folder.");
    } catch {
      setError("Can't reach the account service right now. Try again later.");
    } finally {
      setBusy(false);
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const backend = getBackend();
    if (!backend) {
      setError("Accounts are unavailable right now. You can still run tests.");
      return;
    }
    if (mode === "signup" && !strong) return;
    setBusy(true);
    setError("");
    setNotice("");
    setNeedsVerify(false);
    try {
      const res =
        mode === "signin"
          ? await backend.auth.signIn.email({ email: email.trim(), password })
          : await backend.auth.signUp.email({
              email: email.trim(),
              password,
              name: email.trim().split("@")[0] || "user",
              callbackURL: callbackURL(),
            });
      if (res.error) {
        const err = res.error as { code?: string; status?: number; message?: string };
        const down = err.status === 0 || (typeof err.status === "number" && err.status >= 500);
        if (mode === "signin" && (err.code === "EMAIL_NOT_VERIFIED" || err.status === 403)) {
          setNeedsVerify(true);
          setError("Your email isn't verified yet. Open the verification link we emailed you, or request a new one.");
          return;
        }
        setError(
          down
            ? "Can't reach the account service right now. Try again later. You can still run tests."
            : (err.code && MESSAGES[err.code]) || err.message || "Could not sign in."
        );
        return;
      }
      setPassword("");
      if (mode === "signup") {
        // With email verification required there is no session yet.
        setNotice(`Account created. Check ${email.trim()} for a verification link, then sign in.`);
        setCooldown(60);
        setNeedsVerify(true);
        setMode("signin");
        return;
      }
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
        <span>Password</span>
        <input
          className={styles.input}
          type="password"
          autoComplete={mode === "signin" ? "current-password" : "new-password"}
          required
                    value={password}
          disabled={busy}
          onChange={(e) => setPassword(e.target.value)}
        />
        {mode === "signup" && (
          <ul className={account.checklist} aria-label="Password requirements">
            {rules.map((r) => (
              <li key={r.id} className={r.passed ? account.rulePass : undefined}>
                {r.passed ? "✓" : "○"} {r.label}
              </li>
            ))}
          </ul>
        )}
      </label>
      {notice && (
        <p role="status" className={account.formNotice}>
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className={account.formError}>
          {error}
        </p>
      )}
      {needsVerify && mode === "signin" && email && (
        <div className={account.formActions}>
          <button type="button" className={styles.linkButton} disabled={busy || cooldown > 0} onClick={resend}>
            {cooldown > 0 ? `Resend verification email (${cooldown}s)` : "Resend verification email"}
          </button>
        </div>
      )}
      <div className={account.formActions}>
        <button className={styles.button} type="submit" disabled={busy || !email || !password || (mode === "signup" && !strong)}>
          {busy ? "Working…" : mode === "signin" ? "Sign in" : "Create account"}
        </button>
        <button
          type="button"
          className={styles.linkButton}
          disabled={busy}
          onClick={() => {
            setMode(mode === "signin" ? "signup" : "signin");
            setError("");
            setNotice("");
            setNeedsVerify(false);
          }}
        >
          {mode === "signin" ? "Create an account" : "I already have an account"}
        </button>
      </div>
    </form>
  );
}
