// The whole /api/tests request, with its steps injected, so node:test can drive it with fakes.
// app/api/tests/route.ts supplies the real steps (body reading, quota, docs fetch, the model calls).
//
// One timer starts with the request. When the budget is spent it aborts every step:
//   - still in an early step (reading the body, the quota check, the docs fetch): answer the JSON 504 at once,
//     without waiting for the step. A step that finishes later finds the signal aborted and stops: it consumes
//     no quota and starts no model call.
//   - in the model phase: the question builder gets a short grace period to return a backfilled set (see
//     question-set.mjs); if it cannot, the answer is the same JSON 504.
// Refund: when this request took a unit of the hosted quota and the caller then gets the deadline JSON 504 (it got no
// questions), the unit is given back, once. That includes a 504 sent while the quota step was still running: when it
// later reports a unit taken, the refund follows. A 429, a 503, a success, a BYOK request or a refused consume never
// refunds. A refund that fails is logged by the quota step and the 504 stays as it is.
import { GRACE_MS, createDeadline, failureResponse } from "./question-set.mjs";
export const ROUTE_BUDGET_MS = 23_000;
/**
 * @param {{
 *   request: Request,
 *   budgetMs?: number,
 *   graceMs?: number,
 *   deps: {
 *     readPayload: (request: Request) => Promise<{ ok: true, data: Record<string, unknown> } | { ok: false, response: Response }>,
 *     resolveLlm: (request: Request) => { ok: true, llm: any } | { ok: false, response: Response },
 *     consumeQuota: (request: Request, signal: AbortSignal) => Promise<Response | null | { response: Response | null, refund: (() => Promise<void>) | null }>,
 *     fetchDocs: (url: string, signal: AbortSignal) => Promise<{ text: string, domain: string }>,
 *     build: (llm: any, dl: ReturnType<typeof createDeadline>, text: string) => Promise<{ questions: unknown[], backfill: unknown[] }>,
 *     usage: (llm: any) => unknown,
 *     fatalResponse: (err: unknown) => Response | null,
 *   },
 * }} a
 * @returns {Promise<Response>}
 */
export async function handleTests({ request, budgetMs = ROUTE_BUDGET_MS, graceMs = GRACE_MS, deps }) {
  const dl = createDeadline(budgetMs);
  const phase = { model: false };
  /** The deadline JSON 504s this request built. Only these trigger a refund. */
  const deadlineResponses = new WeakSet();
  const late = () => {
    const f = failureResponse({ timedOut: true });
    const res = Response.json(f.body, { status: f.status });
    deadlineResponses.add(res);
    return res;
  };
  // Refund state for this one request: the quota step's refund handle, and whether the caller got the deadline 504.
  const quota = { refund: /** @type {(() => Promise<void>) | null} */ (null), sent504: false, refunded: false };
  const settleRefund = () => {
    if (!quota.sent504 || !quota.refund || quota.refunded) return;
    quota.refunded = true;
    void quota.refund();
  };
  let timer;
  let graceTimer;
  const backstop = new Promise((resolve) => {
    timer = setTimeout(() => {
      if (!phase.model) resolve(late());
      else graceTimer = setTimeout(() => resolve(late()), graceMs); // the builder's own backfill gets this long
    }, budgetMs);
  });
  const work = (async () => {
    const parsed = await deps.readPayload(request);
    if (dl.signal.aborted) return late();
    if (!parsed.ok) return parsed.response;
    const resolved = deps.resolveLlm(request);
    if (!resolved.ok) return resolved.response;
    const { llm } = resolved;
    const url = parsed.data.url;
    if (typeof url !== "string" || !url.trim()) {
      return Response.json({ error: "Missing url" }, { status: 400 });
    }
    // A hosted run costs one unit of the day's quota. BYOK runs pay their own way and skip it.
    if (!llm.byok) {
      if (dl.signal.aborted) return late(); // a late step must not consume quota
      const out = await deps.consumeQuota(request, dl.signal); // the signal stops it consuming after the deadline
      const rejected = out instanceof Response ? out : (out?.response ?? null);
      if (out && !(out instanceof Response) && out.refund) {
        quota.refund = out.refund;
        settleRefund(); // the 504 may already have gone out while this step was running
      }
      if (dl.signal.aborted) return late();
      if (rejected) return rejected;
    }
    if (dl.signal.aborted) return late();
    let fetched;
    try {
      fetched = await deps.fetchDocs(url.trim(), dl.signal);
    } catch (err) {
      if (dl.signal.aborted) return late();
      return Response.json({ error: `Failed to fetch docs: ${/** @type {Error} */ (err).message}` }, { status: 400 });
    }
    if (dl.signal.aborted) return late(); // no model call after the deadline
    phase.model = true;
    try {
      const built = await deps.build(llm, dl, fetched.text);
      return Response.json({
        questions: built.questions,
        domain: fetched.domain,
        usage: deps.usage(llm),
        ...(built.backfill.length ? { backfill: built.backfill } : {}),
      });
    } catch (err) {
      const rejected = deps.fatalResponse(err);
      if (rejected) return rejected;
      // Past the deadline the answer is a JSON 504, so the platform never has to cut the request.
      const f = failureResponse(err);
      if (f.status === 504) return late();
      return Response.json(f.body, { status: f.status });
    }
  })();
  try {
    const res = await Promise.race([work, backstop]);
    if (deadlineResponses.has(res)) {
      quota.sent504 = true;
      settleRefund();
    }
    return res;
  } finally {
    clearTimeout(timer);
    clearTimeout(graceTimer);
    dl.dispose();
  }
}
