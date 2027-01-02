import { test } from "node:test";
import assert from "node:assert/strict";
import { handleTests } from "../lib/tests-handler.mjs";
import { buildQuestionSet, DEADLINE_MESSAGE } from "../lib/question-set.mjs";
import { consumeHostedRun, consumeUnlessAborted, createQuotaStore, quotaExceededMessage } from "../lib/quota.mjs";

// The whole /api/tests request with fake steps (fictional tool "zorb"). Budgets are short so the tests stay fast.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms).unref());
const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    t.unref();
    signal?.addEventListener("abort", () => (clearTimeout(t), reject(Object.assign(new Error("aborted"), { name: "AbortError" }))), { once: true });
  });
/** A promise that stays pending until `release()` is called. */
const gate = () => {
  let release;
  const promise = new Promise((r) => (release = r));
  return { promise, release };
};
const request = () => new Request("http://localhost/api/tests", { method: "POST" });
const DOCS = { text: "Run zorb start to start the daemon. Zorb stores its cache in the .zorb folder.", domain: "zorb.example" };
const fakes = (over = {}) => {
  const calls = { quota: 0, fetch: 0, build: 0 };
  const deps = {
    readPayload: async () => ({ ok: true, data: { url: "https://zorb.example/docs" } }),
    resolveLlm: () => ({ ok: true, llm: { byok: null } }), // hosted: the quota applies
    consumeQuota: async () => (calls.quota++, null),
    fetchDocs: async () => (calls.fetch++, DOCS),
    build: async () => (calls.build++, { questions: [{ id: "q0" }], backfill: [] }),
    usage: () => ({ inputTokens: 1, outputTokens: 2 }),
    fatalResponse: () => null,
    ...over,
  };
  return { deps, calls };
};
const bodyOf = (r) => r.json();
const LATE = { error: DEADLINE_MESSAGE };

test("a normal request returns the questions, the domain and the usage", async () => {
  const { deps, calls } = fakes();
  const res = await handleTests({ request: request(), budgetMs: 2_000, deps });
  assert.equal(res.status, 200);
  assert.deepEqual(await bodyOf(res), { questions: [{ id: "q0" }], domain: "zorb.example", usage: { inputTokens: 1, outputTokens: 2 } });
  assert.deepEqual(calls, { quota: 1, fetch: 1, build: 1 });
});

test("BYOK skips the quota check, hosted consumes one unit", async () => {
  const byok = fakes({ resolveLlm: () => ({ ok: true, llm: { byok: { provider: "anthropic" } } }) });
  await handleTests({ request: request(), budgetMs: 2_000, deps: byok.deps });
  assert.equal(byok.calls.quota, 0);
  assert.equal(byok.calls.build, 1);
});

test("a request body that never finishes returns the JSON 504 at the deadline, and nothing runs when it finishes later", async () => {
  const hung = gate();
  const { deps, calls } = fakes({ readPayload: () => hung.promise });
  const t0 = Date.now();
  const res = await handleTests({ request: request(), budgetMs: 300, deps });
  const elapsed = Date.now() - t0;
  assert.equal(res.status, 504);
  assert.deepEqual(await bodyOf(res), LATE);
  assert.ok(elapsed >= 270 && elapsed < 450, `answered after ${elapsed} ms`);
  hung.release({ ok: true, data: { url: "https://zorb.example/docs" } }); // the body finally arrives
  await sleep(80);
  assert.deepEqual(calls, { quota: 0, fetch: 0, build: 0 }, "no quota consumed, no fetch, no model call");
});

test("a quota check that never finishes returns the JSON 504 at the deadline, and no model call starts afterwards", async () => {
  const hung = gate();
  const { deps, calls } = fakes({ consumeQuota: async () => (calls.quota++, hung.promise) });
  const t0 = Date.now();
  const res = await handleTests({ request: request(), budgetMs: 300, deps });
  assert.equal(res.status, 504);
  assert.deepEqual(await bodyOf(res), LATE);
  assert.ok(Date.now() - t0 < 450);
  hung.release(null);
  await sleep(80);
  assert.deepEqual(calls, { quota: 1, fetch: 0, build: 0 }, "the quota step had already started; nothing after it ran");
});

test("a docs fetch that never finishes returns the JSON 504 at the deadline, gets the abort, and no model call starts afterwards", async () => {
  const hung = gate();
  let seen;
  const { deps, calls } = fakes({ fetchDocs: async (url, signal) => ((seen = signal), calls.fetch++, hung.promise) });
  const t0 = Date.now();
  const res = await handleTests({ request: request(), budgetMs: 300, deps });
  assert.equal(res.status, 504);
  assert.deepEqual(await bodyOf(res), LATE);
  assert.ok(Date.now() - t0 < 450);
  assert.equal(seen.aborted, true, "the fetch received the route's abort signal");
  hung.release(DOCS);
  await sleep(80);
  assert.equal(calls.build, 0);
});

test("a docs fetch that fails after the deadline is reported as the deadline, not as a fetch error", async () => {
  const { deps } = fakes({ fetchDocs: async (u, signal) => (await wait(5_000, signal), DOCS) });
  const res = await handleTests({ request: request(), budgetMs: 200, deps });
  assert.equal(res.status, 504);
  assert.deepEqual(await bodyOf(res), LATE);
});

test("a deadline in the model phase still allows the grace period for a backfilled set", async () => {
  let n = 0;
  const make = (type, k, bad = false) => Array.from({ length: k }, () => ({ type, question: `How does zorb ${type} ${++n} ${bad ? "BAD" : ""} work?`, keyFacts: [`zorb ${type} fact ${n}`], evidence: [] }));
  const budget = 1_300;
  const t0 = Date.now();
  const { deps } = fakes({
    build: async (llm, dl) => {
      const out = await buildQuestionSet({
        deadline: dl.deadline,
        signal: dl.signal,
        abort: dl.abort,
        minTopupMs: 100,
        minCallMs: 1,
        generate: async (a) => {
          if (/#3/.test(a.label)) await wait(5_000, a.signal); // the last top-up hangs until the deadline aborts it
          return Object.entries(a.request).flatMap(([type, k]) => {
            if (/\.reserve$/.test(a.label)) return make(type, k);
            if (/#1/.test(a.label)) return type === "limits" ? make(type, 1).concat(make(type, 1, true)) : make(type, k);
            return type === "limits" ? make(type, k, true) : make(type, k);
          });
        },
        verify: async (c) => c.filter((q) => !q.question.includes("BAD")),
      });
      return { questions: out.questions, backfill: out.backfill.map((b) => ({ slotType: b.slotType, type: b.question.type })) };
    },
  });
  const res = await handleTests({ request: request(), budgetMs: budget, graceMs: 750, deps });
  const elapsed = Date.now() - t0;
  const body = await bodyOf(res);
  assert.equal(res.status, 200);
  assert.equal(body.questions.length, 12);
  assert.deepEqual(body.backfill, [{ slotType: "limits", type: "setup" }]);
  assert.ok(elapsed >= budget - 30 && elapsed < budget + 450, `returned after ${elapsed} ms`);
});

test("a deadline in the model phase with no way to backfill answers the JSON 504 right after the grace period", async () => {
  const budget = 1_000;
  const grace = 200;
  const aborted = [];
  const t0 = Date.now();
  const { deps } = fakes({
    build: async (llm, dl) =>
      buildQuestionSet({
        deadline: dl.deadline,
        signal: dl.signal,
        abort: dl.abort,
        minCallMs: 1,
        graceMs: grace,
        generate: async (a) => {
          try {
            await wait(5_000, a.signal);
          } catch (e) {
            aborted.push(a.signal.aborted);
            throw e;
          }
          return [];
        },
        verify: async (c) => c,
      }),
  });
  const res = await handleTests({ request: request(), budgetMs: budget, graceMs: grace, deps });
  const elapsed = Date.now() - t0;
  assert.equal(res.status, 504);
  assert.deepEqual(await bodyOf(res), LATE);
  assert.ok(elapsed >= budget - 30 && elapsed < budget + grace + 150, `answered after ${elapsed} ms`);
  assert.deepEqual(aborted, [true, true, true]);
});

test("a fatal BYOK error in the model phase is answered as the key problem, not as a deadline", async () => {
  const fatal = Response.json({ error: "key rejected" }, { status: 401 });
  const { deps } = fakes({ build: async () => Promise.reject(new Error("x")), fatalResponse: () => fatal });
  const res = await handleTests({ request: request(), budgetMs: 1_000, deps });
  assert.equal(res.status, 401);
});

// ── Hosted quota: nothing is consumed after the deadline ───────────────────────
const CALLER = { ip: "203.0.113.7" };
/** The same steps as consumeHostedRunOrReject in lib/quota-server.ts, with a controllable identify(). */
function hostedQuota(store, identify) {
  return async (req, signal) => {
    const out = await consumeUnlessAborted({ identify, consume: (id) => consumeHostedRun(store, req.headers, id), signal });
    if (!out.consumed || out.result.ok) return null;
    return Response.json({ error: quotaExceededMessage(out.result.isSignedIn), code: "quota_exceeded" }, { status: 429 });
  };
}

test("identification that finishes after the JSON 504 consumes no quota and starts no fetch or model call", async () => {
  const store = createQuotaStore();
  const identifying = gate();
  let identifyCalls = 0;
  const { deps, calls } = fakes({
    readPayload: async () => (await sleep(300), { ok: true, data: { url: "https://zorb.example/docs" } }), // the body arrives late
    consumeQuota: hostedQuota(store, () => (identifyCalls++, identifying.promise)),
  });
  const t0 = Date.now();
  const res = await handleTests({ request: request(), budgetMs: 400, deps });
  const elapsed = Date.now() - t0;
  assert.equal(res.status, 504);
  assert.deepEqual(await bodyOf(res), LATE);
  assert.ok(elapsed >= 370 && elapsed < 550, `answered after ${elapsed} ms`);
  assert.equal(identifyCalls, 1, "identification had started before the deadline");
  identifying.release(CALLER); // identification finishes after the 504
  await sleep(80);
  assert.equal(store.peek(CALLER).used, 0, "the quota store recorded no consumption");
  assert.deepEqual(calls, { quota: 0, fetch: 0, build: 0 }, "no docs fetch and no model call started");
});

test("a hosted request that completes consumes exactly one unit, and a BYOK request consumes none", async () => {
  const store = createQuotaStore();
  const hosted = fakes({ consumeQuota: hostedQuota(store, async () => CALLER) });
  const res = await handleTests({ request: request(), budgetMs: 2_000, deps: hosted.deps });
  assert.equal(res.status, 200);
  assert.equal(store.peek(CALLER).used, 1);
  assert.equal(hosted.calls.build, 1);

  let identified = 0;
  const byok = fakes({
    resolveLlm: () => ({ ok: true, llm: { byok: { provider: "anthropic" } } }),
    consumeQuota: hostedQuota(store, async () => (identified++, CALLER)),
  });
  const res2 = await handleTests({ request: request(), budgetMs: 2_000, deps: byok.deps });
  assert.equal(res2.status, 200);
  assert.equal(identified, 0, "BYOK never identifies for the quota");
  assert.equal(store.peek(CALLER).used, 1, "still one unit: BYOK consumed nothing");
  assert.equal(byok.calls.build, 1);
});

test("consumeUnlessAborted consumes when live and never after the signal is aborted", async () => {
  const store = createQuotaStore();
  const ctl = new AbortController();
  const live = await consumeUnlessAborted({ identify: async () => CALLER, consume: (id) => store.consume(id), signal: ctl.signal });
  assert.equal(live.consumed, true);
  assert.equal(store.peek(CALLER).used, 1);
  ctl.abort();
  const late = await consumeUnlessAborted({ identify: async () => CALLER, consume: (id) => store.consume(id), signal: ctl.signal });
  assert.deepEqual(late, { consumed: false });
  assert.equal(store.peek(CALLER).used, 1);
  // No signal: unchanged behavior.
  assert.equal((await consumeUnlessAborted({ identify: async () => CALLER, consume: (id) => store.consume(id) })).consumed, true);
  assert.equal(store.peek(CALLER).used, 2);
});
