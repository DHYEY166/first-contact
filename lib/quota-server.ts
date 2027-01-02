// Server-side only. Connects the quota store to requests: who is calling, and the 429 responses.
import { createServerAuth } from "@aws-amplifygen3/auth-js/server";
import {
  clientIp,
  consumeHostedRun,
  consumeUnlessAborted,
  createQuotaStore,
  quotaExceededMessage,
  type BurstRoute,
  type QuotaIdentity,
  type QuotaStore,
} from "@/lib/quota.mjs";

const AUTH_TIMEOUT_MS = 3_000;

// Route bundles and dev reloads can load this module more than once, so the store hangs off globalThis.
const g = globalThis as typeof globalThis & { __fcQuotaStore?: QuotaStore };
export const quotaStore: QuotaStore = (g.__fcQuotaStore ??= createQuotaStore());

/**
 * Who is calling: the signed-in user ID when the request carries a valid session, else the client IP.
 * An unreachable auth service or a request with no cookies counts as anonymous (the stricter limit).
 */
export async function identify(request: Request): Promise<QuotaIdentity> {
  const ip = clientIp(request.headers);
  const url = process.env.AMPLIFY_BACKEND_URL ?? "";
  const publishableKey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? "";
  if (!url || !publishableKey || !request.headers.get("cookie")) return { ip };
  try {
    const auth = createServerAuth({
      baseUrl: `${url.replace(/\/+$/, "")}/auth`,
      publishableKey,
      cookies: request,
      fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(AUTH_TIMEOUT_MS) }),
    });
    const { data } = await auth.getUser();
    return data.user?.id ? { ip, userId: data.user.id } : { ip };
  } catch {
    return { ip };
  }
}

/**
 * Takes one hosted run for /api/tests. Returns a 429 response when the day's limit is reached, else null.
 * With a `signal` (the route's deadline), nothing is consumed if it is aborted while the caller is being identified;
 * the caller then sees null and checks the signal itself.
 */
export async function consumeHostedRunOrReject(request: Request, signal?: AbortSignal): Promise<Response | null> {
  const out = await consumeUnlessAborted({
    identify: () => identify(request),
    consume: (identity) => consumeHostedRun(quotaStore, request.headers, identity),
    signal,
  });
  if (!out.consumed || out.result.ok) return null;
  return Response.json({ error: quotaExceededMessage(out.result.isSignedIn), code: "quota_exceeded" }, { status: 429 });
}

/**
 * Burst cap for hosted /api/answer, /api/grade and /api/lesson, so they cannot be called directly
 * in bulk without starting /api/tests. BYOK requests are never limited. Null when the call may go on.
 */
export async function burstGuard(request: Request, route: BurstRoute, byok: boolean): Promise<Response | null> {
  if (byok) return null;
  const identity = await identify(request);
  const result = quotaStore.burst(identity, route);
  if (result.ok) return null;
  return Response.json(
    { error: "Too many requests from this client. Wait a moment and try again.", code: "burst_limited" },
    { status: 429, headers: { "Retry-After": String(result.retryAfterSec) } }
  );
}
