// Quota limits, identity helpers and burst caps. Pure logic with an injectable clock, so it is unit tested
// without a server (npm run test:quota). The server glue lives in lib/quota-server.ts.
//
// The hosted DAILY quota is a shared counter in the database (lib/shared-quota.mjs), so every server
// instance sees the same count. The in-process store below still serves the per-route BURST caps, which are
// per instance on purpose. Its daily counter methods are not used by the hosted path any more.

export const ANON_DAILY_LIMIT = 5;
export const USER_DAILY_LIMIT = 10;

/** Per-route burst caps for hosted calls that do not start a run: calls per rolling fixed window. */
export const BURST_WINDOW_MS = 60_000;
export const BURST_LIMITS = Object.freeze({
  // One run is 6 answers + 6 grades + 1 lesson (12 + 1 when a lesson is generated later), plus retries.
  answer: 30,
  grade: 45,
  lesson: 6,
});

const MAX_IDENTITIES = 50_000;
const MAX_IP_CHARS = 64;

/** True when the request carries any x-byok-* header: the caller pays for the model, so no hosted quota applies. */
export function hasByokHeaders(headers) {
  for (const name of headers.keys()) {
    if (name.toLowerCase().startsWith("x-byok-")) return true;
  }
  return false;
}

/** Client IP: first entry of x-forwarded-for, else x-real-ip, else "unknown". */
export function clientIp(headers) {
  const forwarded = headers.get("x-forwarded-for");
  const first = forwarded ? forwarded.split(",")[0].trim() : "";
  const candidate = first || (headers.get("x-real-ip") ?? "").trim();
  return candidate ? candidate.slice(0, MAX_IP_CHARS) : "unknown";
}

/** The UTC calendar day of a timestamp, as YYYY-MM-DD. */
export function utcDay(nowMs) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

/** The start of the next UTC day, as an ISO string. */
export function nextUtcMidnight(nowMs) {
  const d = new Date(nowMs);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString();
}

export function dailyLimitFor(isSignedIn) {
  return isSignedIn ? USER_DAILY_LIMIT : ANON_DAILY_LIMIT;
}

export function quotaExceededMessage(isSignedIn) {
  return isSignedIn
    ? "You've used all 10 hosted runs for today. Switch to Bring Your Own Key for unlimited runs, or try again tomorrow."
    : "You've used all 5 free hosted runs for today. Sign in for 10/day, switch to Bring Your Own Key for unlimited runs, or try again tomorrow.";
}

/**
 * A quota store. An identity is { userId?: string, ip: string }: a user ID wins over the IP.
 * `now` returns epoch milliseconds.
 */
export function createQuotaStore({ now = () => Date.now(), maxIdentities = MAX_IDENTITIES } = {}) {
  let day = utcDay(now());
  const used = new Map(); // key -> runs used on `day`
  const bursts = new Map(); // route:key -> { start, count }

  const keyOf = (identity) => (identity.userId ? `u:${identity.userId}` : `ip:${identity.ip}`);
  const rollDay = () => {
    const today = utcDay(now());
    if (today !== day) {
      day = today;
      used.clear();
    }
  };
  const evictOldest = (map) => {
    while (map.size >= maxIdentities) map.delete(map.keys().next().value);
  };
  const snapshot = (identity, count) => {
    const isSignedIn = Boolean(identity.userId);
    const limit = dailyLimitFor(isSignedIn);
    return {
      limit,
      used: Math.min(count, limit),
      remaining: Math.max(0, limit - count),
      isSignedIn,
      resetsAt: nextUtcMidnight(now()),
    };
  };

  return {
    /** Current quota. Never consumes. */
    peek(identity) {
      rollDay();
      return snapshot(identity, used.get(keyOf(identity)) ?? 0);
    },
    /** Takes one hosted run if any is left. `ok` is false when the day's limit is reached. */
    consume(identity) {
      rollDay();
      const key = keyOf(identity);
      const count = used.get(key) ?? 0;
      if (count >= dailyLimitFor(Boolean(identity.userId))) return { ok: false, ...snapshot(identity, count) };
      if (!used.has(key)) evictOldest(used);
      used.set(key, count + 1);
      return { ok: true, ...snapshot(identity, count + 1) };
    },
    /** Counts one call to a non-run hosted route. `ok` is false once the identity is over the window's cap. */
    burst(identity, route) {
      const cap = BURST_LIMITS[route];
      if (!cap) return { ok: true, retryAfterSec: 0 };
      const t = now();
      const key = `${route}:${keyOf(identity)}`;
      const slot = bursts.get(key);
      if (!slot || t - slot.start >= BURST_WINDOW_MS) {
        if (!slot) evictOldest(bursts);
        bursts.set(key, { start: t, count: 1 });
        return { ok: true, retryAfterSec: 0 };
      }
      if (slot.count >= cap) {
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((slot.start + BURST_WINDOW_MS - t) / 1000)) };
      }
      slot.count++;
      return { ok: true, retryAfterSec: 0 };
    },
  };
}

/**
 * Takes one hosted run for a request. BYOK requests bypass the store entirely: they never consume
 * and never check the hosted quota.
 */
export function consumeHostedRun(store, headers, identity) {
  if (hasByokHeaders(headers)) return { ok: true, bypass: true };
  return { bypass: false, ...store.consume(identity) };
}

/**
 * Identifies the caller, then takes one hosted run, unless the request was aborted while it was identifying.
 * Identification can be slow (an auth call), and a request that already answered its deadline must not use up a
 * unit of the day's quota when identification finally finishes. Nothing is consumed once `signal` is aborted.
 * `consume` may be synchronous or return a promise.
 * @template I, R
 * @param {{ identify: () => Promise<I>, consume: (identity: I) => R | Promise<R>, signal?: AbortSignal }} a
 * @returns {Promise<{ consumed: false } | { consumed: true, result: R }>}
 */
export async function consumeUnlessAborted({ identify, consume, signal }) {
  const identity = await identify();
  if (signal?.aborted) return { consumed: false };
  return { consumed: true, result: await consume(identity) };
}
