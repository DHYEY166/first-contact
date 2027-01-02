// The hosted daily quota as a counter shared by every server instance. It lives in the app's Amplify Gen 3
// Postgres database (migrations/20261217120000_create_hosted_quota.sql, 20270102073923_hosted_quota_server_only.sql)
// and is reached through SECURITY DEFINER functions that only service_role may run: the server calls them with a
// SigV4-signed client (lib/quota-rpc.mjs), never with the publishable key. Plain .mjs with rpc injected, so node:test
// can run it against a fake database without a server.
//
// Rules:
//   - One row per identity per UTC day; the database increments it atomically and refuses at the limit.
//   - Any database problem (error, timeout, bad reply, no backend) throws QuotaUnavailableError. Callers
//     refuse the hosted run (fail closed). There is no fallback to unlimited runs or to a per-instance counter.
//   - BYOK requests (any x-byok-* header) never touch the counter.
//   - Nothing is consumed once the request's abort signal is set while the caller is being identified.
//   - The identity is hashed with QUOTA_HASH_SECRET. Without a secret every check fails closed (503).
//   - A consume that already started is never cancelled by the request's abort (only by the database timeout), so
//     the app always learns whether the increment committed. A consumed unit can be given back once (refund) when
//     the request then ends with the deadline 504.
import { createHmac } from "node:crypto";
import { consumeUnlessAborted, hasByokHeaders, quotaExceededMessage } from "./quota.mjs";
/** Per database call. With identification (3 s) this keeps the quota step well inside the 23 s route budget. */
export const DB_TIMEOUT_MS = 2_500;
export const QUOTA_UNAVAILABLE_MESSAGE =
  "Hosted runs are unavailable right now because the daily limit could not be checked. Try again later, or switch to Bring Your Own Key.";
export class QuotaUnavailableError extends Error {
  /** @param {string} detail what went wrong (for server logs only; never shown to the caller) */
  constructor(detail) {
    super(QUOTA_UNAVAILABLE_MESSAGE);
    this.name = "QuotaUnavailableError";
    this.detail = detail;
  }
}
/**
 * The key stored in the database: "u:<hex>" for a signed-in user, "ip:<hex>" otherwise. The hex part is an
 * HMAC-SHA-256 of the user id or IP address keyed with the secret, so no raw address or id is stored and nobody
 * without the secret can compute the key for a given caller. There is no default secret: without one this throws
 * QuotaUnavailableError, so the hosted run is refused (fail closed).
 * @param {{ userId?: string | null, ip: string }} identity
 * @param {string | undefined} secret
 */
export function identityKey(identity, secret) {
  if (typeof secret !== "string" || secret.length === 0) throw new QuotaUnavailableError("QUOTA_HASH_SECRET is not set");
  const kind = identity.userId ? "u" : "ip";
  const raw = identity.userId ? String(identity.userId) : String(identity.ip);
  return `${kind}:${createHmac("sha256", secret).update(raw).digest("hex")}`;
}
/** The instant after the UTC day `day` (YYYY-MM-DD): when the counter resets. */
const resetOf = (/** @type {string} */ day) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString();
const isCount = (/** @type {unknown} */ n) => typeof n === "number" && Number.isInteger(n) && n >= 0;
/**
 * @param {{
 *   rpc: (fn: string, args: Record<string, unknown>, signal: AbortSignal) => PromiseLike<{ data: unknown, error: unknown }>,
 *   secret?: string,
 *   timeoutMs?: number,
 * }} o
 */
export function createSharedQuota({ rpc, secret, timeoutMs = DB_TIMEOUT_MS }) {
  /**
   * One database call, bounded by the database timeout (and by `signal` when one is given: peek only), then read.
   * A consume or refund gets no request signal, so the request's abort never cancels it mid-flight.
   */
  async function send(/** @type {string} */ fn, /** @type {{ userId?: string | null, ip: string }} */ identity, /** @type {AbortSignal | undefined} */ signal) {
    const key = identityKey(identity, secret); // throws QuotaUnavailableError without a secret: no database call
    const limit = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
    if (limit.aborted) throw new QuotaUnavailableError(`${fn}: aborted before the call`);
    let reply;
    try {
      reply = await Promise.race([
        Promise.resolve(rpc(fn, { p_identity: key }, limit)),
        new Promise((_, reject) => limit.addEventListener("abort", () => reject(new Error("the database call timed out or was aborted")), { once: true })),
      ]);
    } catch (err) {
      throw new QuotaUnavailableError(`${fn}: ${/** @type {Error} */ (err)?.message ?? err}`);
    }
    const { data, error } = /** @type {{ data: any, error: any }} */ (reply ?? {});
    if (error) throw new QuotaUnavailableError(`${fn}: ${error?.message ?? error?.code ?? "database error"}`);
    return Array.isArray(data) ? data[0] : data;
  }
  /** A counter call that returns today's status. */
  async function call(/** @type {string} */ fn, /** @type {{ userId?: string | null, ip: string }} */ identity, /** @type {AbortSignal | undefined} */ signal) {
    const row = await send(fn, identity, signal);
    const daily = row?.daily_limit;
    if (!row || !isCount(row.used_count) || !isCount(daily) || daily < 1 || typeof row.quota_day !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(row.quota_day)) {
      throw new QuotaUnavailableError(`${fn}: unexpected reply`);
    }
    const used = Math.min(row.used_count, daily);
    return {
      row,
      status: {
        limit: daily,
        used,
        remaining: Math.max(0, daily - row.used_count),
        isSignedIn: Boolean(identity.userId),
        resetsAt: resetOf(row.quota_day.slice(0, 10)),
      },
    };
  }
  return {
    /** Today's quota for an identity. Never consumes. Throws QuotaUnavailableError on any database problem. */
    async peek(identity, signal) {
      return (await call("peek_hosted_run", identity, signal)).status;
    },
    /**
     * Takes one hosted run if any is left. `ok` is false at the limit. Throws QuotaUnavailableError on any database
     * problem. Not cancelled by the request's abort: only the database timeout ends it.
     */
    async consume(identity) {
      const { row, status } = await call("consume_hosted_run", identity, undefined);
      if (typeof row.allowed !== "boolean") throw new QuotaUnavailableError("consume_hosted_run: unexpected reply");
      return { ok: row.allowed, ...status };
    },
    /** Gives one of today's hosted runs back (never below 0; no row: nothing). Throws QuotaUnavailableError on any problem. */
    async refund(identity) {
      const row = await send("refund_hosted_run", identity, undefined);
      if (!row || !isCount(row.used_count)) throw new QuotaUnavailableError("refund_hosted_run: unexpected reply");
      return { used: row.used_count };
    },
  };
}
/**
 * Takes one hosted run for a request, or does nothing:
 *   { bypass: true }        BYOK request: the counter is not touched
 *   { consumed: false }     the request was aborted while the caller was being identified: the counter is not called
 *   { consumed: true, result }  the counter answered ({ ok, ...status })
 * Throws QuotaUnavailableError when the counter cannot be used (the caller must refuse the run).
 * @param {{ shared: ReturnType<typeof createSharedQuota>, headers: { keys(): Iterable<string> }, identify: () => Promise<{ userId?: string | null, ip: string }>, signal?: AbortSignal }} a
 */
export async function consumeHostedShared({ shared, headers, identify, signal }) {
  if (hasByokHeaders(headers)) return { bypass: true };
  /** @type {{ userId?: string | null, ip: string } | null} */
  let who = null;
  const out = await consumeUnlessAborted({ identify, consume: (identity) => ((who = identity), shared.consume(identity)), signal });
  return out.consumed ? { bypass: false, consumed: true, result: out.result, identity: who } : { bypass: false, consumed: false };
}

/** HTTP 503: a hosted run is refused (or the quota cannot be shown) because the daily limit could not be checked. */
export function quotaUnavailableResponse() {
  return Response.json(
    { error: QUOTA_UNAVAILABLE_MESSAGE, code: "quota_unavailable" },
    { status: 503, headers: { "Retry-After": "30", "Cache-Control": "no-store" } },
  );
}
/**
 * The /api/tests quota step.
 *   response: null when the run may go on (a BYOK request, a unit was taken, or the request was aborted while the caller
 *             was identified: the caller must check its signal), a 429 at the day's limit, and a 503 when the counter
 *             cannot be used (no secret, no backend, a database problem): the run is refused, there is no fallback.
 *   refund:   set only when this request took a unit. Calling it gives that unit back, at most once, whatever the number
 *             of calls. A refund that fails is logged and swallowed: it never allows more runs.
 * @param {{ shared: ReturnType<typeof createSharedQuota>, headers: { keys(): Iterable<string> }, identify: () => Promise<{ userId?: string | null, ip: string }>, signal?: AbortSignal, log?: (err: unknown) => void, logRefund?: (err: unknown) => void }} a
 * @returns {Promise<{ response: Response | null, refund: (() => Promise<void>) | null }>}
 */
export async function consumeHostedOrReject({ shared, headers, identify, signal, log, logRefund }) {
  try {
    const out = await consumeHostedShared({ shared, headers, identify, signal });
    if (out.bypass || !out.consumed) return { response: null, refund: null };
    if (!out.result.ok) {
      return { response: Response.json({ error: quotaExceededMessage(out.result.isSignedIn), code: "quota_exceeded" }, { status: 429 }), refund: null };
    }
    const identity = out.identity;
    /** @type {Promise<void> | null} */
    let once = null;
    const refund = () =>
      (once ??= shared.refund(identity).then(
        () => undefined,
        (err) => {
          logRefund?.(err);
        },
      ));
    return { response: null, refund };
  } catch (err) {
    if (signal?.aborted) return { response: null, refund: null }; // the route already answered its deadline
    log?.(err);
    return { response: quotaUnavailableResponse(), refund: null };
  }
}
