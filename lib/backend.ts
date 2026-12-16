// Browser client for the Amplify backend. The URL and publishable key are inlined at build
// (next.config.ts). Both are safe in browser code: row level security protects the data.
// Without a backend (the values are empty) every helper degrades to "unavailable" instead of throwing.
import { createClient, type BackendClient } from "@aws-amplifygen3/backend-client-js";

const url = process.env.AMPLIFY_BACKEND_URL ?? "";
const key = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? "";

export const backendConfigured = Boolean(url && key);

let client: BackendClient | null = null;

/** The shared browser client, or null when no backend is configured or it cannot be created. */
export function getBackend(): BackendClient | null {
  if (!backendConfigured) return null;
  if (!client) {
    try {
      client = createClient(url, key);
    } catch {
      return null;
    }
  }
  return client;
}

/** A fresh anonymous client for server code (no shared session between requests). Null when unavailable. */
export function createServerBackend(): BackendClient | null {
  if (!backendConfigured) return null;
  try {
    return createClient(url, key);
  } catch {
    return null;
  }
}
