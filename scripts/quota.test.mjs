// Unit test, no network:  npm run test:quota
import test from "node:test";
import assert from "node:assert/strict";
import {
  ANON_DAILY_LIMIT,
  BURST_LIMITS,
  BURST_WINDOW_MS,
  USER_DAILY_LIMIT,
  clientIp,
  consumeHostedRun,
  createQuotaStore,
  hasByokHeaders,
  nextUtcMidnight,
  quotaExceededMessage,
} from "../lib/quota.mjs";

const h = (o) => new Headers(o);
const clock = (iso) => {
  let t = Date.parse(iso);
  return { now: () => t, set: (v) => (t = Date.parse(v)), add: (ms) => (t += ms) };
};
const anon = { ip: "203.0.113.7" };
const user = { ip: "203.0.113.7", userId: "user-1" };

test("limits are 5 anonymous and 10 signed in", () => {
  assert.equal(ANON_DAILY_LIMIT, 5);
  assert.equal(USER_DAILY_LIMIT, 10);
});

test("anonymous visitors get 5 hosted runs per UTC day", () => {
  const store = createQuotaStore({ now: clock("2026-03-10T12:00:00Z").now });
  for (let i = 1; i <= 5; i++) {
    const r = store.consume(anon);
    assert.equal(r.ok, true);
    assert.equal(r.remaining, 5 - i);
  }
  const sixth = store.consume(anon);
  assert.equal(sixth.ok, false);
  assert.equal(sixth.used, 5);
  assert.equal(sixth.remaining, 0);
  assert.equal(sixth.isSignedIn, false);
  assert.equal(store.consume(anon).used, 5, "a refused run is not counted");
});

test("signed-in users get 10 hosted runs per UTC day, keyed by user ID not IP", () => {
  const store = createQuotaStore({ now: clock("2026-03-10T12:00:00Z").now });
  for (let i = 0; i < 10; i++) assert.equal(store.consume(user).ok, true);
  const eleventh = store.consume(user);
  assert.equal(eleventh.ok, false);
  assert.equal(eleventh.limit, 10);
  assert.equal(eleventh.isSignedIn, true);
  // The same IP as an anonymous visitor still has its own 5.
  assert.equal(store.peek(anon).remaining, 5);
  // The same user from another IP shares the one count.
  assert.equal(store.consume({ ip: "198.51.100.9", userId: "user-1" }).ok, false);
  // A different user is independent.
  assert.equal(store.consume({ ip: "203.0.113.7", userId: "user-2" }).ok, true);
});

test("peek never consumes", () => {
  const store = createQuotaStore({ now: clock("2026-03-10T12:00:00Z").now });
  for (let i = 0; i < 20; i++) store.peek(anon);
  assert.deepEqual(
    { ...store.peek(anon), resetsAt: undefined },
    { limit: 5, used: 0, remaining: 5, isSignedIn: false, resetsAt: undefined }
  );
});

test("the quota resets at 00:00 UTC", () => {
  const c = clock("2026-03-10T23:59:59Z");
  const store = createQuotaStore({ now: c.now });
  for (let i = 0; i < 5; i++) store.consume(anon);
  assert.equal(store.consume(anon).ok, false);
  assert.equal(store.peek(anon).resetsAt, "2026-03-11T00:00:00.000Z");
  c.set("2026-03-11T00:00:00Z");
  assert.equal(store.peek(anon).remaining, 5);
  assert.equal(store.consume(anon).ok, true);
});

test("resetsAt rolls over month and year ends", () => {
  assert.equal(nextUtcMidnight(Date.parse("2026-12-31T10:00:00Z")), "2027-01-01T00:00:00.000Z");
  assert.equal(nextUtcMidnight(Date.parse("2026-02-28T23:59:59Z")), "2026-03-01T00:00:00.000Z");
});

test("IP comes from the first x-forwarded-for entry", () => {
  assert.equal(clientIp(h({ "x-forwarded-for": "203.0.113.7, 10.0.0.1, 10.0.0.2" })), "203.0.113.7");
  assert.equal(clientIp(h({ "x-forwarded-for": "  203.0.113.7  " })), "203.0.113.7");
});

test("IP falls back to x-real-ip, then unknown", () => {
  assert.equal(clientIp(h({ "x-real-ip": "198.51.100.4" })), "198.51.100.4");
  assert.equal(clientIp(h({ "x-forwarded-for": "", "x-real-ip": "198.51.100.4" })), "198.51.100.4");
  assert.equal(clientIp(h({})), "unknown");
  assert.equal(clientIp(h({ "x-forwarded-for": "x".repeat(500) })).length, 64);
});

test("BYOK headers are detected, other headers are not", () => {
  assert.equal(hasByokHeaders(h({ "x-byok-api-key": "k" })), true);
  assert.equal(hasByokHeaders(h({ "X-BYOK-Provider": "openai" })), true);
  assert.equal(hasByokHeaders(h({ "content-type": "application/json" })), false);
});

test("BYOK requests never consume or check the hosted quota", () => {
  const store = createQuotaStore({ now: clock("2026-03-10T12:00:00Z").now });
  const byok = h({ "x-byok-provider": "anthropic", "x-byok-model": "m", "x-byok-api-key": "k" });
  for (let i = 0; i < 100; i++) assert.deepEqual(consumeHostedRun(store, byok, anon), { ok: true, bypass: true });
  assert.equal(store.peek(anon).used, 0);
  // Even a visitor whose hosted quota is spent can still run with their own key.
  for (let i = 0; i < 5; i++) consumeHostedRun(store, h({}), anon);
  assert.equal(consumeHostedRun(store, h({}), anon).ok, false);
  assert.equal(consumeHostedRun(store, byok, anon).ok, true);
  assert.equal(store.peek(anon).used, 5);
});

test("hosted requests through consumeHostedRun do consume", () => {
  const store = createQuotaStore({ now: clock("2026-03-10T12:00:00Z").now });
  const r = consumeHostedRun(store, h({}), user);
  assert.equal(r.bypass, false);
  assert.equal(r.remaining, 9);
});

test("exceeded messages match the product copy", () => {
  assert.equal(
    quotaExceededMessage(false),
    "You've used all 5 free hosted runs for today. Sign in for 10/day, switch to Bring Your Own Key for unlimited runs, or try again tomorrow."
  );
  assert.equal(
    quotaExceededMessage(true),
    "You've used all 10 hosted runs for today. Switch to Bring Your Own Key for unlimited runs, or try again tomorrow."
  );
});

test("burst cap limits a route per identity and resets after the window", () => {
  const c = clock("2026-03-10T12:00:00Z");
  const store = createQuotaStore({ now: c.now });
  for (let i = 0; i < BURST_LIMITS.lesson; i++) assert.equal(store.burst(anon, "lesson").ok, true);
  const over = store.burst(anon, "lesson");
  assert.equal(over.ok, false);
  assert.ok(over.retryAfterSec >= 1 && over.retryAfterSec <= BURST_WINDOW_MS / 1000);
  assert.equal(store.burst(anon, "answer").ok, true, "routes are counted separately");
  assert.equal(store.burst({ ip: "198.51.100.9" }, "lesson").ok, true, "identities are counted separately");
  c.add(BURST_WINDOW_MS);
  assert.equal(store.burst(anon, "lesson").ok, true);
});

test("the store stays bounded", () => {
  const store = createQuotaStore({ now: clock("2026-03-10T12:00:00Z").now, maxIdentities: 3 });
  for (let i = 0; i < 10; i++) store.consume({ ip: `10.0.0.${i}` });
  assert.equal(store.consume({ ip: "10.0.0.0" }).ok, true);
});
