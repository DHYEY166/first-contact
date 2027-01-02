// Unit test, no network:  npm run test:sharedquota
// The database is a fake that follows the SQL in migrations/20261217120000_create_hosted_quota.sql
// (atomic upsert, limit by identity kind, UTC day). Identities and addresses are fictional.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  QUOTA_UNAVAILABLE_MESSAGE, QuotaUnavailableError, consumeHostedOrReject, consumeHostedShared, createSharedQuota, identityKey,
} from "../lib/shared-quota.mjs";
import { ANON_DAILY_LIMIT, USER_DAILY_LIMIT, quotaExceededMessage } from "../lib/quota.mjs";
import { handleTests } from "../lib/tests-handler.mjs";
import { createSignedRpc } from "../lib/quota-rpc.mjs";
import { DEADLINE_MESSAGE } from "../lib/question-set.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms).unref());
const zorbAnon = { ip: "203.0.113.7" }; // documentation address range
const zorbAnon2 = { ip: "198.51.100.23" };
const zorbUser = { ip: "203.0.113.7", userId: "zorb-user-1" };
// A fictional, test-only secret, passed straight into the quota module. The application has no default.
const TEST_SECRET = "zorb-test-only-secret";

/** A fake database with the same behavior as the two SQL functions. One instance = one shared database. */
function fakeDb({ clock = { now: Date.parse("2026-03-10T15:00:00Z") }, fail } = {}) {
  const rows = new Map();
  const calls = [];
  const rpc = async (fn, args) => {
    calls.push({ fn, args });
    if (fail) return fail(fn, args);
    const id = args.p_identity;
    if (!/^(u|ip):[0-9a-f]{64}$/.test(id)) return { data: null, error: { message: "invalid identity", code: "22023" } };
    const day = new Date(clock.now).toISOString().slice(0, 10);
    const limit = id.startsWith("u:") ? 10 : 5;
    const key = `${id}|${day}`;
    const used = rows.get(key) ?? 0;
    if (fn === "peek_hosted_run") return { data: [{ used_count: used, daily_limit: limit, quota_day: day }], error: null };
    if (fn === "refund_hosted_run") {
      if (!rows.has(key)) return { data: [{ used_count: 0, quota_day: day }], error: null }; // no row: nothing
      const next = Math.max(0, used - 1);
      rows.set(key, next);
      return { data: [{ used_count: next, quota_day: day }], error: null };
    }
    if (used < limit) {
      rows.set(key, used + 1); // insert ... on conflict do update set used = used + 1 where used < limit
      return { data: [{ allowed: true, used_count: used + 1, daily_limit: limit, quota_day: day }], error: null };
    }
    return { data: [{ allowed: false, used_count: used, daily_limit: limit, quota_day: day }], error: null };
  };
  return { rpc, rows, calls, clock };
}
const instance = (db, o = {}) => createSharedQuota({ rpc: db.rpc, secret: TEST_SECRET, ...o });
const keyFor = (db, identity) => [...db.rows.keys()].filter((k) => k.startsWith(identityKey(identity, TEST_SECRET) + "|")).map((k) => db.rows.get(k))[0] ?? 0;
/** consumeHostedOrReject returns { response, refund }: the response alone, for the older checks. */
const respOf = async (p) => (await p).response;

test("an anonymous visitor gets 5 hosted runs a day, then is refused without the count moving", async () => {
  const db = fakeDb();
  const q = instance(db);
  for (let i = 1; i <= ANON_DAILY_LIMIT; i++) {
    const r = await q.consume(zorbAnon);
    assert.equal(r.ok, true);
    assert.equal(r.used, i);
    assert.equal(r.limit, 5);
    assert.equal(r.isSignedIn, false);
  }
  const refused = await q.consume(zorbAnon);
  assert.equal(refused.ok, false);
  assert.equal(refused.used, 5);
  assert.equal(refused.remaining, 0);
  assert.equal(keyFor(db, zorbAnon), 5, "the row at its limit is not incremented");
});

test("a signed-in user gets 10 hosted runs a day", async () => {
  const db = fakeDb();
  const q = instance(db);
  for (let i = 1; i <= USER_DAILY_LIMIT; i++) assert.equal((await q.consume(zorbUser)).ok, true);
  const refused = await q.consume(zorbUser);
  assert.equal(refused.ok, false);
  assert.equal(refused.limit, 10);
  assert.equal(refused.isSignedIn, true);
  assert.equal(keyFor(db, zorbUser), 10);
});

test("two server instances share one count: what one consumes the other sees", async () => {
  const db = fakeDb();
  const a = instance(db);
  const b = instance(db);
  for (let i = 0; i < 3; i++) await a.consume(zorbAnon);
  assert.equal((await b.peek(zorbAnon)).used, 3, "the quota endpoint on another instance shows the runs counted elsewhere");
  assert.equal((await b.consume(zorbAnon)).used, 4);
  assert.equal((await a.consume(zorbAnon)).used, 5);
  assert.equal((await b.consume(zorbAnon)).ok, false);
});

test("many concurrent runs never exceed the limit", async () => {
  const db = fakeDb();
  const results = await Promise.all(Array.from({ length: 20 }, (_, i) => instance(db).consume(zorbAnon)));
  assert.equal(results.filter((r) => r.ok).length, 5);
  assert.equal(keyFor(db, zorbAnon), 5);
});

test("peek reads the same counter and never consumes", async () => {
  const db = fakeDb();
  const q = instance(db);
  await q.consume(zorbAnon);
  for (let i = 0; i < 4; i++) assert.equal((await q.peek(zorbAnon)).used, 1);
  const s = await q.peek(zorbAnon);
  assert.deepEqual([s.limit, s.used, s.remaining, s.isSignedIn], [5, 1, 4, false]);
  assert.equal((await q.peek(zorbAnon2)).used, 0);
  assert.ok(db.calls.filter((c) => c.fn === "consume_hosted_run").length === 1);
});

test("identities are separate, hashed (no raw address or id is sent), and a user id wins over the address", async () => {
  const db = fakeDb();
  const q = instance(db, { secret: "zorb-secret" });
  await q.consume(zorbAnon);
  await q.consume(zorbAnon2);
  await q.consume(zorbUser);
  assert.equal(db.rows.size, 3);
  for (const c of db.calls) {
    assert.match(c.args.p_identity, /^(u|ip):[0-9a-f]{64}$/);
    assert.ok(!c.args.p_identity.includes("203.0.113") && !c.args.p_identity.includes("zorb-user"));
  }
  assert.ok(identityKey(zorbUser, TEST_SECRET).startsWith("u:"));
  assert.ok(identityKey(zorbAnon, TEST_SECRET).startsWith("ip:"));
  assert.notEqual(identityKey(zorbUser, TEST_SECRET), identityKey({ ip: zorbUser.ip }, TEST_SECRET)); // same address, different identity
  assert.notEqual(identityKey(zorbAnon, "one"), identityKey(zorbAnon, "two"));
  assert.equal(identityKey(zorbAnon, "one"), identityKey({ ip: "203.0.113.7" }, "one"));
});

test("the day is the UTC day: the counter resets at 7:00 PM Eastern standard time (00:00 UTC)", async () => {
  const db = fakeDb({ clock: { now: Date.parse("2026-01-15T23:59:59Z") } }); // 6:59:59 PM EST
  const q = instance(db);
  for (let i = 0; i < 5; i++) await q.consume(zorbAnon);
  const before = await q.consume(zorbAnon);
  assert.equal(before.ok, false);
  assert.equal(before.resetsAt, "2026-01-16T00:00:00.000Z");
  db.clock.now = Date.parse("2026-01-16T00:00:00Z"); // 7:00 PM EST: a new UTC day
  const after = await q.consume(zorbAnon);
  assert.equal(after.ok, true);
  assert.equal(after.used, 1);
  assert.equal(after.resetsAt, "2026-01-17T00:00:00.000Z");
});

test("BYOK requests skip the counter entirely: no identification, no database call", async () => {
  const db = fakeDb();
  let identified = 0;
  for (const name of ["x-byok-provider", "x-byok-model", "X-BYOK-Api-Key", "x-byok-anything"]) {
    const out = await consumeHostedShared({ shared: instance(db), headers: new Headers({ [name]: "zorb" }), identify: async () => (identified++, zorbAnon) });
    assert.deepEqual(out, { bypass: true });
    assert.deepEqual(await consumeHostedOrReject({ shared: instance(db), headers: new Headers({ [name]: "zorb" }), identify: async () => (identified++, zorbAnon) }), { response: null, refund: null });
  }
  assert.equal(identified, 0);
  assert.equal(db.calls.length, 0);
});

test("a request aborted while the caller is being identified never calls the counter", async () => {
  const db = fakeDb();
  const ctl = new AbortController();
  const out = await consumeHostedShared({
    shared: instance(db),
    headers: new Headers(),
    identify: async () => (await sleep(30), ctl.abort(), zorbAnon), // the deadline passes during identification
    signal: ctl.signal,
  });
  assert.deepEqual(out, { bypass: false, consumed: false });
  assert.equal(db.calls.length, 0);
  assert.equal(db.rows.size, 0);
  assert.deepEqual(await consumeHostedOrReject({ shared: instance(db), headers: new Headers(), identify: async () => (ctl.abort(), zorbAnon), signal: ctl.signal }), { response: null, refund: null });
  assert.equal(db.calls.length, 0);
});

test("a database error refuses the run with a 503 and a clear message, with no fallback", async () => {
  const bad = [
    ["an error reply", () => ({ data: null, error: { message: "connection refused", code: "08006" } })],
    ["a thrown error", () => Promise.reject(new Error("socket hang up"))],
    ["an empty reply", () => ({ data: [], error: null })],
    ["a reply without the fields", () => ({ data: [{ allowed: true }], error: null })],
    ["a negative count", () => ({ data: [{ allowed: true, used_count: -1, daily_limit: 5, quota_day: "2026-03-10" }], error: null })],
    ["no reply", () => undefined],
  ];
  for (const [name, fail] of bad) {
    const logs = [];
    const db = fakeDb({ fail });
    const res = await respOf(consumeHostedOrReject({ shared: instance(db), headers: new Headers(), identify: async () => zorbAnon, log: (e) => logs.push(e) }));
    assert.equal(res.status, 503, name);
    const body = await res.json();
    assert.equal(body.error, QUOTA_UNAVAILABLE_MESSAGE);
    assert.equal(body.code, "quota_unavailable");
    assert.match(body.error, /unavailable.*daily limit could not be checked.*try again later.*Bring Your Own Key/i);
    assert.ok(logs[0] instanceof QuotaUnavailableError, name);
    assert.ok(!JSON.stringify(body).includes("connection refused"), "database detail is not shown to the caller");
    assert.equal(db.calls.length, 1, "one call and no retry, no fallback counter");
  }
});

test("a database call that hangs ends at the database timeout, well inside the route budget", async () => {
  const db = fakeDb({ fail: () => new Promise(() => {}) }); // never answers
  const t0 = Date.now();
  const res = await respOf(consumeHostedOrReject({ shared: instance(db, { timeoutMs: 150 }), headers: new Headers(), identify: async () => zorbAnon }));
  assert.equal(res.status, 503);
  assert.ok(Date.now() - t0 < 400, `took ${Date.now() - t0} ms`);
});

test("a 429 is answered when the limit is reached, and a 503 is not confused with it", async () => {
  const db = fakeDb();
  const q = instance(db);
  const ask = () => respOf(consumeHostedOrReject({ shared: q, headers: new Headers(), identify: async () => zorbAnon }));
  for (let i = 0; i < 5; i++) assert.equal(await ask(), null);
  const res = await ask();
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { error: quotaExceededMessage(false), code: "quota_exceeded" });
});

test("the quota endpoint's read fails the same way when the database is down", async () => {
  const q = instance(fakeDb({ fail: () => ({ data: null, error: { message: "down" } }) }));
  await assert.rejects(q.peek(zorbAnon), (e) => e instanceof QuotaUnavailableError && e.message === QUOTA_UNAVAILABLE_MESSAGE);
});

// ── Through the whole /api/tests request ──────────────────────────────────────
const request = () => new Request("http://localhost/api/tests", { method: "POST" });
const DOCS = { text: "Run zorb start to start the daemon.", domain: "zorb.example" };
function route(db, over = {}) {
  const calls = { fetch: 0, build: 0 };
  const shared = instance(db, { timeoutMs: 200 });
  const deps = {
    readPayload: async () => ({ ok: true, data: { url: "https://zorb.example/docs" } }),
    resolveLlm: () => ({ ok: true, llm: { byok: null } }),
    consumeQuota: (req, signal) => consumeHostedOrReject({ shared, headers: req.headers, identify: async () => zorbAnon, signal }),
    fetchDocs: async () => (calls.fetch++, DOCS),
    build: async () => (calls.build++, { questions: [], backfill: [] }),
    usage: () => ({}),
    fatalResponse: () => null,
    ...over,
  };
  return { deps, calls };
}

test("a hosted run through /api/tests uses exactly one unit; the 6th is a 429", async () => {
  const db = fakeDb();
  for (let i = 1; i <= 5; i++) {
    const { deps, calls } = route(db);
    const res = await handleTests({ request: request(), budgetMs: 2_000, deps });
    assert.equal(res.status, 200);
    assert.equal(keyFor(db, zorbAnon), i);
    assert.equal(calls.build, 1);
  }
  const { deps, calls } = route(db);
  const res = await handleTests({ request: request(), budgetMs: 2_000, deps });
  assert.equal(res.status, 429);
  assert.equal(calls.fetch + calls.build, 0);
});

test("a database error makes /api/tests answer 503 before any docs fetch or model call", async () => {
  const db = fakeDb({ fail: () => ({ data: null, error: { message: "down" } }) });
  const { deps, calls } = route(db);
  const res = await handleTests({ request: request(), budgetMs: 2_000, deps });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, "quota_unavailable");
  assert.equal(calls.fetch + calls.build, 0);
});

test("a BYOK request through /api/tests never touches the counter", async () => {
  const db = fakeDb();
  const { deps, calls } = route(db, { resolveLlm: () => ({ ok: true, llm: { byok: { provider: "anthropic" } } }) });
  const res = await handleTests({ request: request(), budgetMs: 2_000, deps });
  assert.equal(res.status, 200);
  assert.equal(db.calls.length, 0);
  assert.equal(calls.build, 1);
});

test("an abort during identification answers the JSON 504 and the counter is never called", async () => {
  const db = fakeDb();
  let release;
  const identifying = new Promise((r) => (release = r));
  const shared = instance(db);
  const { deps, calls } = route(db, {
    consumeQuota: (req, signal) => consumeHostedOrReject({ shared, headers: req.headers, identify: () => identifying, signal }),
  });
  const res = await handleTests({ request: request(), budgetMs: 250, deps });
  assert.equal(res.status, 504);
  assert.deepEqual(await res.json(), { error: DEADLINE_MESSAGE });
  release(zorbAnon); // identification finishes after the 504
  await sleep(60);
  assert.equal(db.calls.length, 0);
  assert.equal(db.rows.size, 0);
  assert.equal(calls.fetch + calls.build, 0);
});

test("a slow database call stays inside the route budget: the run is refused long before the deadline", async () => {
  const db = fakeDb({ fail: () => new Promise(() => {}) });
  const { deps } = route(db);
  const t0 = Date.now();
  const res = await handleTests({ request: request(), budgetMs: 5_000, deps });
  assert.equal(res.status, 503);
  assert.ok(Date.now() - t0 < 600, `refused after ${Date.now() - t0} ms`);
});

// ── The migration ──────────────────────────────────────────────────────────────
const sql = readFileSync(new URL("../migrations/20261217120000_create_hosted_quota.sql", import.meta.url), "utf8");
const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

test("the migration makes a private table: RLS on, no policy, no grant to anon or authenticated", () => {
  assert.match(code, /create table public\.hosted_quota/);
  assert.match(code, /primary key \(identity, day\)/);
  assert.match(code, /alter table public\.hosted_quota enable row level security/);
  assert.match(code, /revoke all on public\.hosted_quota from public, anon, authenticated/);
  assert.doesNotMatch(code, /create policy/i);
  assert.doesNotMatch(code, /grant\s+(select|insert|update|delete|all)[^;]*on\s+(table\s+)?public\.hosted_quota/i);
  assert.doesNotMatch(code, /disable row level security/i);
});

test("the functions are security definer with an empty search_path, use the atomic upsert, and only the two roles can run them", () => {
  assert.match(code, /create function public\.consume_hosted_run\(p_identity text\)/);
  assert.match(code, /create function public\.peek_hosted_run\(p_identity text\)/);
  assert.equal((code.match(/security definer set search_path = ''/g) ?? []).length, 2);
  assert.match(code, /on conflict \(identity, day\) do update set used = q\.used \+ 1\s+where q\.used < v_limit/);
  assert.match(code, /\(now\(\) at time zone 'utc'\)::date/);
  assert.match(code, /case when p_identity like 'u:%' then 10 else 5 end/);
  // (The grants this first migration made to anon and authenticated are revoked by the next migration: see below.)
  assert.doesNotMatch(code, /q\.identity <> |identity !=/); // nothing reads other identities
  assert.match(code, /q\.identity = p_identity/);
});

test("the SQL limits match the app's limits", () => {
  assert.match(code, /then 10 else 5 end/);
  assert.equal(USER_DAILY_LIMIT, 10);
  assert.equal(ANON_DAILY_LIMIT, 5);
});

// ── Server-only: the second migration ─────────────────────────────────────────
const sql2 = readFileSync(new URL("../migrations/20270102073923_hosted_quota_server_only.sql", import.meta.url), "utf8");
const code2 = sql2.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

test("the second migration takes execute away from anon and authenticated and gives it to service_role only", () => {
  for (const f of ["consume_hosted_run", "peek_hosted_run", "refund_hosted_run"]) {
    assert.match(code2, new RegExp(`revoke execute on function public\\.${f}\\(text\\) from public, anon, authenticated`));
    assert.match(code2, new RegExp(`grant execute on function public\\.${f}\\(text\\) to service_role;`));
  }
  assert.doesNotMatch(code2, /to\s+[^;]*\b(anon|authenticated)\b[^;]*;/i, "nothing is granted to anon or authenticated");
  assert.doesNotMatch(code2, /grant\s+[^;]*on\s+(table\s+)?public\.hosted_quota/i, "the table is not granted");
  assert.doesNotMatch(code2, /disable row level security|create policy/i);
  assert.match(code2, /create function public\.refund_hosted_run\(p_identity text\)[\s\S]*security definer set search_path = ''/);
  assert.match(code2, /set used = q\.used - 1\s+where q\.identity = p_identity and q\.day = v_day and q\.used > 0/);
  assert.doesNotMatch(code2, /insert into/i, "a refund never creates a row");
  assert.ok("20270102073923" > "20261217120000", "the new file sorts after the applied one");
});

// ── Required hash secret ──────────────────────────────────────────────────────
test("a missing or empty QUOTA_HASH_SECRET fails closed with the 503, and no database call is made", async () => {
  for (const secret of [undefined, ""]) {
    const db = fakeDb();
    const logs = [];
    const shared = createSharedQuota({ rpc: db.rpc, secret });
    const out = await consumeHostedOrReject({ shared, headers: new Headers(), identify: async () => zorbAnon, log: (e) => logs.push(e) });
    assert.equal(out.response.status, 503);
    assert.equal(out.refund, null);
    const body = await out.response.json();
    assert.deepEqual(body, { error: QUOTA_UNAVAILABLE_MESSAGE, code: "quota_unavailable" });
    assert.equal(logs[0].detail, "QUOTA_HASH_SECRET is not set");
    await assert.rejects(shared.peek(zorbAnon), (e) => e instanceof QuotaUnavailableError);
    assert.equal(db.calls.length, 0, "nothing is hashed with a default and nothing reaches the database");
    assert.throws(() => identityKey(zorbAnon, secret), QuotaUnavailableError);
  }
});

test("a missing secret makes the whole hosted /api/tests answer 503 before any work", async () => {
  const db = fakeDb();
  const shared = createSharedQuota({ rpc: db.rpc, secret: undefined });
  const { deps, calls } = route(db, { consumeQuota: (req, signal) => consumeHostedOrReject({ shared, headers: req.headers, identify: async () => zorbAnon, signal }) });
  const res = await handleTests({ request: request(), budgetMs: 2_000, deps });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).code, "quota_unavailable");
  assert.equal(calls.fetch + calls.build, 0);
  assert.equal(db.calls.length, 0);
});

test("BYOK still skips the counter when the secret is missing", async () => {
  const db = fakeDb();
  let identified = 0;
  const shared = createSharedQuota({ rpc: db.rpc, secret: undefined });
  const out = await consumeHostedOrReject({ shared, headers: new Headers({ "x-byok-provider": "anthropic" }), identify: async () => (identified++, zorbAnon) });
  assert.deepEqual(out, { response: null, refund: null });
  assert.equal(identified, 0);
  assert.equal(db.calls.length, 0);
});

test("the application source has no default hash secret", () => {
  const src = readFileSync(new URL("../lib/shared-quota.mjs", import.meta.url), "utf8");
  assert.ok(!src.includes("first-contact-hosted-quota"));
  assert.doesNotMatch(src, /secret\s*\|\|\s*["']/);
  const server = readFileSync(new URL("../lib/quota-server.ts", import.meta.url), "utf8");
  assert.match(server, /secret: process\.env\.QUOTA_HASH_SECRET,/);
  assert.ok(!server.includes(TEST_SECRET));
});

// ── Signed client, not the publishable key ────────────────────────────────────
test("the counter is called through a signed client created with only the URL and a credential provider", async () => {
  const made = [];
  const rpcCalls = [];
  const provider = () => ({ accessKeyId: "zorb", secretAccessKey: "zorb" });
  const rpc = createSignedRpc({
    url: "http://localhost:3001",
    credentials: () => provider,
    createClient: (...args) => {
      made.push(args);
      return { rpc: (fn, a) => ({ abortSignal: (sig) => (rpcCalls.push({ fn, a, sig }), Promise.resolve({ data: [{ used_count: 0, daily_limit: 5, quota_day: "2026-03-10" }], error: null })) }) };
    },
  });
  const shared = createSharedQuota({ rpc, secret: TEST_SECRET });
  await shared.peek(zorbAnon);
  await shared.peek(zorbAnon);
  assert.equal(made.length, 1, "one client, reused");
  assert.equal(made[0].length, 2, "createClient(url, options): no key argument");
  assert.equal(made[0][0], "http://localhost:3001");
  assert.deepEqual(Object.keys(made[0][1]), ["awsCredentialsProvider"]);
  assert.equal(made[0][1].awsCredentialsProvider, provider);
  assert.ok(!JSON.stringify(made).includes("hpk_"), "no publishable key");
  assert.equal(rpcCalls[0].fn, "peek_hosted_run");
  assert.ok(rpcCalls[0].sig instanceof AbortSignal);
});

test("a missing backend URL or a failing signed client is a 503, never a fallback", async () => {
  for (const rpc of [
    createSignedRpc({ url: undefined, credentials: () => null, createClient: () => assert.fail("no client without a URL") }),
    createSignedRpc({ url: "http://localhost:3001", credentials: () => null, createClient: () => { throw new Error("cannot sign"); } }),
    createSignedRpc({ url: "http://localhost:3001", credentials: () => null, createClient: () => ({ rpc: () => ({ abortSignal: () => Promise.reject(new Error("403 from the backend")) }) }) }),
  ]) {
    const out = await consumeHostedOrReject({ shared: createSharedQuota({ rpc, secret: TEST_SECRET }), headers: new Headers(), identify: async () => zorbAnon });
    assert.equal(out.response.status, 503);
  }
});

test("the quota server module uses the signed client for the counter, not the publishable-key client", () => {
  const server = readFileSync(new URL("../lib/quota-server.ts", import.meta.url), "utf8");
  assert.match(server, /createSignedRpc\(\{/);
  assert.match(server, /createClient\(url, \{ awsCredentialsProvider: /);
  assert.match(server, /fromNodeProviderChain\(\)/);
  assert.doesNotMatch(server, /createServerBackend/);
  // The publishable key appears only in identify() (reading the signed-in user), never near the counter.
  const counter = server.slice(server.indexOf("const sharedQuota"), server.indexOf("const reasonOf"));
  assert.doesNotMatch(counter, /PUBLISHABLE_KEY|hpk_/);
});

test("a consume is not cancelled by the request's abort: only the database timeout ends it", async () => {
  const seen = [];
  const ctl = new AbortController();
  const shared = createSharedQuota({
    secret: TEST_SECRET,
    timeoutMs: 1_000,
    rpc: async (fn, a, sig) => {
      seen.push(sig);
      ctl.abort(); // the route deadline passes while the consume is in flight
      await sleep(40);
      return { data: [{ allowed: true, used_count: 1, daily_limit: 5, quota_day: "2026-03-10" }], error: null };
    },
  });
  const out = await consumeHostedShared({ shared, headers: new Headers(), identify: async () => zorbAnon, signal: ctl.signal });
  assert.equal(out.consumed, true);
  assert.equal(out.result.ok, true, "the committed increment is reported, so it can be refunded");
  assert.equal(seen[0].aborted, false, "the database call's signal is not the request's signal");
});

// ── Refund after a deadline 504 ───────────────────────────────────────────────
/** A handler whose model phase hangs past the deadline, so the caller gets the deadline 504 after a consume. */
function lateRoute(db, shared, over = {}) {
  return route(db, {
    consumeQuota: (req, signal) => consumeHostedOrReject({ shared, headers: req.headers, identify: async () => zorbAnon, signal }),
    build: (llm, dl) => new Promise((_, reject) => dl.signal.addEventListener("abort", () => reject(Object.assign(new Error("x"), { timedOut: true })))),
    ...over,
  });
}

test("a successful consume followed by the deadline 504 is refunded once", async () => {
  const db = fakeDb();
  const shared = instance(db);
  const { deps } = lateRoute(db, shared);
  const res = await handleTests({ request: request(), budgetMs: 250, graceMs: 50, deps });
  assert.equal(res.status, 504);
  assert.deepEqual(await res.json(), { error: DEADLINE_MESSAGE });
  await sleep(50);
  assert.equal(keyFor(db, zorbAnon), 0, "the unit was given back");
  assert.equal(db.calls.filter((c) => c.fn === "refund_hosted_run").length, 1);
});

test("a 504 sent while the consume was still in flight is refunded once the consume reports a unit taken", async () => {
  const db = fakeDb();
  const slow = createSharedQuota({
    secret: TEST_SECRET,
    rpc: async (fn, a) => {
      if (fn === "consume_hosted_run") await sleep(350); // still running at the 250 ms deadline
      return db.rpc(fn, a);
    },
  });
  const { deps, calls } = lateRoute(db, slow);
  const t0 = Date.now();
  const res = await handleTests({ request: request(), budgetMs: 250, deps });
  assert.equal(res.status, 504);
  assert.ok(Date.now() - t0 < 350, "the 504 did not wait for the consume");
  assert.equal(db.calls.filter((c) => c.fn === "refund_hosted_run").length, 0, "nothing to refund yet");
  await sleep(250); // the consume commits, then the refund follows
  assert.equal(db.calls.filter((c) => c.fn === "consume_hosted_run").length, 1);
  assert.equal(db.calls.filter((c) => c.fn === "refund_hosted_run").length, 1);
  assert.equal(keyFor(db, zorbAnon), 0);
  assert.equal(calls.fetch + calls.build, 0, "no work after the deadline");
});

test("no refund for a success, a 429, a 503, a BYOK request, or an abort before the counter was called", async () => {
  const refunds = (db) => db.calls.filter((c) => c.fn === "refund_hosted_run").length;
  // success
  let db = fakeDb();
  let r = route(db, { consumeQuota: (req, signal) => consumeHostedOrReject({ shared: instance(db), headers: req.headers, identify: async () => zorbAnon, signal }) });
  assert.equal((await handleTests({ request: request(), budgetMs: 2_000, deps: r.deps })).status, 200);
  // 429 (already at the limit)
  const full = fakeDb();
  for (let i = 0; i < 5; i++) await instance(full).consume(zorbAnon);
  r = route(full);
  assert.equal((await handleTests({ request: request(), budgetMs: 2_000, deps: r.deps })).status, 429);
  // 503 (database down)
  const down = fakeDb({ fail: () => ({ data: null, error: { message: "down" } }) });
  r = route(down);
  assert.equal((await handleTests({ request: request(), budgetMs: 2_000, deps: r.deps })).status, 503);
  // BYOK with a late 504
  const byok = fakeDb();
  r = lateRoute(byok, instance(byok), { resolveLlm: () => ({ ok: true, llm: { byok: { provider: "anthropic" } } }) });
  assert.equal((await handleTests({ request: request(), budgetMs: 200, graceMs: 30, deps: r.deps })).status, 504);
  // aborted during identification: no consume, so no refund
  const idle = fakeDb();
  let release;
  const identifying = new Promise((res) => (release = res));
  r = route(idle, { consumeQuota: (req, signal) => consumeHostedOrReject({ shared: instance(idle), headers: req.headers, identify: () => identifying, signal }) });
  assert.equal((await handleTests({ request: request(), budgetMs: 200, deps: r.deps })).status, 504);
  release(zorbAnon);
  await sleep(80);
  assert.equal(refunds(db) + refunds(full) + refunds(down) + refunds(byok) + refunds(idle), 0);
  assert.equal(keyFor(db, zorbAnon), 1, "the successful run keeps its unit");
  assert.equal(keyFor(full, zorbAnon), 5);
  assert.equal(byok.calls.length + idle.calls.length, 0);
});

test("a refused consume (at the limit) followed by a 504 is not refunded", async () => {
  const db = fakeDb();
  for (let i = 0; i < 5; i++) await instance(db).consume(zorbAnon);
  const slow = createSharedQuota({ secret: TEST_SECRET, rpc: async (fn, a) => (await sleep(300), db.rpc(fn, a)) });
  const { deps } = lateRoute(db, slow);
  const res = await handleTests({ request: request(), budgetMs: 200, deps });
  assert.equal(res.status, 504);
  await sleep(200);
  assert.equal(db.calls.filter((c) => c.fn === "refund_hosted_run").length, 0);
  assert.equal(keyFor(db, zorbAnon), 5);
});

test("the refund handle refunds at most once however often it is called, and a failed refund is only logged", async () => {
  const db = fakeDb();
  const out = await consumeHostedOrReject({ shared: instance(db), headers: new Headers(), identify: async () => zorbAnon });
  assert.equal(out.response, null);
  await Promise.all([out.refund(), out.refund(), out.refund()]);
  await out.refund();
  assert.equal(db.calls.filter((c) => c.fn === "refund_hosted_run").length, 1);
  assert.equal(keyFor(db, zorbAnon), 0);
  // A refund that fails: logged, swallowed, nothing more allowed.
  const flaky = fakeDb();
  const logs = [];
  const shared = createSharedQuota({ secret: TEST_SECRET, rpc: (fn, a) => (fn === "refund_hosted_run" ? Promise.reject(new Error("refund down")) : flaky.rpc(fn, a)) });
  const got = await consumeHostedOrReject({ shared, headers: new Headers(), identify: async () => zorbAnon, logRefund: (e) => logs.push(e) });
  await got.refund();
  assert.equal(logs.length, 1);
  assert.ok(logs[0] instanceof QuotaUnavailableError);
  assert.equal(keyFor(flaky, zorbAnon), 1, "the unit stays used");
});

test("a deadline 504 with a failing refund is still the same 504", async () => {
  const db = fakeDb();
  const logs = [];
  const shared = createSharedQuota({ secret: TEST_SECRET, rpc: (fn, a) => (fn === "refund_hosted_run" ? Promise.resolve({ data: null, error: { message: "down" } }) : db.rpc(fn, a)) });
  const { deps } = lateRoute(db, shared, {
    consumeQuota: (req, signal) => consumeHostedOrReject({ shared, headers: req.headers, identify: async () => zorbAnon, signal, logRefund: (e) => logs.push(e) }),
  });
  const res = await handleTests({ request: request(), budgetMs: 200, graceMs: 30, deps });
  assert.equal(res.status, 504);
  assert.deepEqual(await res.json(), { error: DEADLINE_MESSAGE });
  await sleep(50);
  assert.equal(logs.length, 1);
  assert.equal(keyFor(db, zorbAnon), 1);
});
