"use client";
// Tracks who is signed in. Never throws: an unreachable or paused backend becomes "unavailable".
import { useCallback, useEffect, useState } from "react";
import { backendConfigured, getBackend } from "@/lib/backend";

export type SessionState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "out" }
  | { status: "in"; email: string };

const EVENT = "fc-session-changed";

async function load(): Promise<SessionState> {
  const backend = getBackend();
  if (!backendConfigured || !backend) return { status: "unavailable" };
  try {
    const { data, error } = await backend.auth.getSession();
    if (error) {
      // status 0 is a network failure; 5xx is a paused or restarting backend. A plain 401 is just signed out.
      const status = (error as { status?: number }).status;
      return status === 0 || (typeof status === "number" && status >= 500)
        ? { status: "unavailable" }
        : { status: "out" };
    }
    const user = data?.session?.user;
    return user ? { status: "in", email: user.email ?? "your account" } : { status: "out" };
  } catch {
    return { status: "unavailable" };
  }
}

/** Call after sign-in, sign-up or sign-out so every component using the hook refreshes. */
export function notifySessionChanged(): void {
  window.dispatchEvent(new Event(EVENT));
}

export function useSession(): SessionState {
  const [state, setState] = useState<SessionState>({ status: "loading" });
  const refresh = useCallback(() => {
    void load().then(setState);
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener(EVENT, refresh);
    return () => window.removeEventListener(EVENT, refresh);
  }, [refresh]);
  return state;
}
