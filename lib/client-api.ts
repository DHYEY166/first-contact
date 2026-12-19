// Browser helpers for the JSON API routes: base64 request bodies, throttle backoff, typed errors.
// Shared by the single-URL flow on the home page and the Docs Suite runner.
import { BYOK_HEADERS } from "@/lib/byok.mjs";

export type ErrorKind = "url" | "fetch" | "throttled" | "timeout" | "network" | "auth" | "quota" | "other";

export class ApiError extends Error {
  constructor(
    message: string,
    public kind: ErrorKind,
    public status?: number
  ) {
    super(message);
  }
}

// Request bodies go out as {"payload": base64(JSON)}; see lib/payload.ts.
export function toBase64(text: string): string {
  let binary = "";
  new TextEncoder().encode(text).forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

const THROTTLE_RE = /too many requests|throttl|rate exceeded|rate limit/i;
const MAX_THROTTLE_RETRIES = 3;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function postOnce<T>(path: string, body: unknown, extraHeaders: Record<string, string>): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...extraHeaders },
      body: JSON.stringify({ payload: toBase64(JSON.stringify(body)) }),
      signal: AbortSignal.timeout(100_000),
    });
  } catch (err) {
    if ((err as Error).name === "TimeoutError") {
      throw new ApiError("The server took too long to respond.", "timeout");
    }
    throw new ApiError("Could not reach the server. Check your connection.", "network");
  }
  const text = await resp.text();
  let data: { error?: string; code?: string } | null = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Non-JSON body, for example a gateway timeout page.
  }
  if (resp.ok && data) return data as T;

  const message = data?.error ?? `HTTP ${resp.status}`;
  if (resp.status === 401 && extraHeaders[BYOK_HEADERS.apiKey]) {
    throw new ApiError(message, "auth", resp.status);
  }
  // The daily hosted limit is final for today: no backoff and retry.
  if (resp.status === 429 && data?.code === "quota_exceeded") {
    throw new ApiError(message, "quota", resp.status);
  }
  if (resp.status === 429 || THROTTLE_RE.test(message)) {
    throw new ApiError(message, "throttled", resp.status);
  }
  if (resp.status === 504 || resp.status === 503 || /timed out/i.test(message)) {
    throw new ApiError(data?.error ?? "The request timed out.", "timeout", resp.status);
  }
  if (resp.status === 400 && /^Failed to fetch docs/i.test(message)) {
    throw new ApiError(message.replace(/^Failed to fetch docs:\s*/i, ""), "fetch", resp.status);
  }
  if (resp.status === 400 && /^Bad request/i.test(message)) {
    throw new ApiError(message.replace(/^Bad request:\s*/i, ""), "url", resp.status);
  }
  throw new ApiError(message, "other", resp.status);
}

/** Posts one request. Backs off and retries a few times when the model provider throttles. */
export async function post<T>(
  path: string,
  body: unknown,
  onNotice: (msg: string) => void,
  extraHeaders: Record<string, string> = {}
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await postOnce<T>(path, body, extraHeaders);
      onNotice("");
      return result;
    } catch (err) {
      const e = err as ApiError;
      if (e.kind !== "throttled" || attempt >= MAX_THROTTLE_RETRIES) {
        onNotice("");
        throw e;
      }
      const wait = 4 * (attempt + 1);
      for (let s = wait; s > 0; s--) {
        onNotice(
          `${extraHeaders[BYOK_HEADERS.apiKey] ? "Your model provider is" : "Bedrock is"} throttling requests. Retrying in ${s}s (retry ${attempt + 1} of ${MAX_THROTTLE_RETRIES}).`
        );
        await sleep(1000);
      }
      onNotice("");
    }
  }
}
