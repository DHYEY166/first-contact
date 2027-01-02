// Server-side only. Connects the quota store to requests: who is calling, and the 429 responses.
// The shared daily counter is called as service_role (SigV4, no key): this module must stay server-only.
import { createServerAuth } from "@aws-amplifygen3/auth-js/server";
import { createClient } from "@aws-amplifygen3/backend-client-js";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";
import { createSignedRpc } from "@/lib/quota-rpc.mjs";
import {
  clientIp,
  createQuotaStore,
  type BurstRoute,
  type QuotaIdentity,
  type QuotaStore,
  type QuotaStatus,
} from "@/lib/quota.mjs";
import { QuotaUnavailableError, consumeHostedOrReject, createSharedQuota, quotaUnavailableResponse } from "@/lib/shared-quota.mjs";

const AUTH_TIMEOUT_MS = 3_000;

// Route bundles and dev reloads can load this module more than once, so the store hangs off globalThis.
const g = globalThis as typeof globalThis & { __fcQuotaStore?: QuotaStore };
// In process, per instance: used only for the burst caps. The hosted DAILY quota is shared (see below).
export const quotaStore: QuotaStore = (g.__fcQuotaStore ??= createQuotaStore());
/**
 * The shared daily counter: SECURITY DEFINER functions in the app's own database that only service_role may run.
 * The server calls them with a SigV4-signed client and no publishable key: createClient(url, { awsCredentialsProvider }).
 * Deployed code signs as the environment role (amplifygen3:Connect, allowed in the default scoped mode) for AWS_REGION;
 * the local stack signs with placeholder credentials. A missing AMPLIFY_BACKEND_URL or a failed signed call is a 503.
 * QUOTA_HASH_SECRET keys the hash of each identity and is required: without it every hosted check is a 503.
 */
const sharedQuota = createSharedQuota({
  secret: process.env.QUOTA_HASH_SECRET,
  rpc: createSignedRpc({
    url: process.env.AMPLIFY_BACKEND_URL,
    // No key: the SigV4 signature alone makes the call service_role.
    createClient: (url, options) =>
      createClient(url, { awsCredentialsProvider: options.awsCredentialsProvider as ReturnType<typeof fromNodeProviderChain> }),
    credentials: () => fromNodeProviderChain(),
  }),
});
// Logs the reason only (never the secret or the identity key).
const reasonOf = (err: unknown) => (err as QuotaUnavailableError)?.detail ?? String((err as Error)?.message ?? err);
const logUnavailable = (err: unknown) => console.error(JSON.stringify({ tag: "hosted-quota-unavailable", detail: reasonOf(err) }));
const logRefundFailed = (err: unknown) => console.error(JSON.stringify({ tag: "hosted-quota-refund-failed", detail: reasonOf(err) }));
/** Today's hosted quota for a caller from the shared counter. Never consumes. A 503 response when the counter cannot be read. */
export async function peekHostedQuota(request: Request): Promise<QuotaStatus | Response> {
  try {
    return await sharedQuota.peek(await identify(request), request.signal);
  } catch (err) {
    logUnavailable(err);
    return quotaUnavailableResponse();
  }
}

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
 * Takes one hosted run for /api/tests from the shared counter. `response` is null when the run may go on, a 429 when the
 * day's limit is reached, and a 503 when the counter cannot be checked (the run is refused: there is no fallback). BYOK
 * requests (any x-byok-* header) skip the counter. With a `signal` (the route's deadline), the counter is not called if it
 * is aborted while the caller is being identified. `refund` is set when a unit was taken: the handler calls it once if the
 * caller then gets the deadline 504.
 */
export function consumeHostedRunOrReject(
  request: Request,
  signal?: AbortSignal
): Promise<{ response: Response | null; refund: (() => Promise<void>) | null }> {
  return consumeHostedOrReject({
    shared: sharedQuota,
    headers: request.headers,
    identify: () => identify(request),
    signal,
    log: logUnavailable,
    logRefund: logRefundFailed,
  });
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
