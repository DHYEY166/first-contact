// Builds the full set of 12 questions (6 types x 2) inside a fixed time budget.
// Plain .mjs with the model calls injected, so node:test can run it with mocked calls.
//
// Flow:
//   1. First pass: three groups of two types. Each group generates its questions (2 candidates per type, no
//      spares) and verifies them as soon as its own generation finishes. The groups run at the same time.
//   2. Merge: accepted questions are merged; a question or key fact already used by an earlier one is dropped.
//      Candidates that passed every check but are beyond a type's need are kept as verified spares.
//   3. Top-up tries: the types still missing are split across the same three groups and the groups run at the
//      same time. Only while there is time for a generate and a verify call.
//      The first top-up also runs one reserve group next to the normal groups. It asks for 1 extra question for up
//      to 3 types that are already full, and keeps what passes as verified spares for the backfill below.
//   4. Backfill: when the tries or the time run out, each empty slot is filled with a verified spare of another
//      type whose own type is already full (at most 3 per type). Only when fewer than 12 checked candidates
//      exist in total does the build fail.
//   5. A timer at the deadline aborts all model calls, gives the builder a short grace period to finish
//      (backfill included), then answers with the normal "Could not build a full set" error.
// A fatal error (a rejected key, an unknown model) aborts the sibling groups and is rethrown at once.
export const QUESTION_TYPES = ["setup", "everyday", "config", "errors", "limits", "trap"];
/** Three groups of two types, for the first pass and for every top-up. */
export const TYPE_GROUPS = [QUESTION_TYPES.slice(0, 2), QUESTION_TYPES.slice(2, 4), QUESTION_TYPES.slice(4)];
export const PER_TYPE = 2;
export const TOTAL_QUESTIONS = QUESTION_TYPES.length * PER_TYPE;
/** Backfill never gives a type more than this many questions. */
export const MAX_PER_TYPE = 3;
export const MAX_TRIES = 3; // the first pass plus up to two top-up tries
// Top-up tries ask for SPARE candidates per missing question. Asked for exactly one, the model tends to
// return the same duplicate or misaligned item every time, so a single gap failed the whole set.
export const SPARE = 3;
/** The reserve group (first top-up only) asks for one extra question for at most this many full types. */
export const RESERVE_TYPES = 3;
/** A top-up try needs this much time left: one generate call and one verify call. */
export const MIN_TOPUP_MS = 8_000;
/** A single model call is not started with less time than this left. */
export const MIN_CALL_MS = 1_500;
/** Kept back from each call's timeout so the answer can be built before the deadline. */
export const CALL_MARGIN_MS = 500;
/** After the deadline, how long the builder gets to return a backfilled set before the route answers 504. */
export const GRACE_MS = 750;
export const OUT_OF_TIME = "out of time budget";
export const DEADLINE_MESSAGE = `Could not build a full set of ${TOTAL_QUESTIONS} questions. Last problem: ${OUT_OF_TIME}`;
export const norm = (/** @type {string} */ s) => s.toLowerCase().replace(/\s+/g, " ").trim();
/** Trims text, and returns null when the item breaks the content rules (1 to 4 non-empty facts). */
export function cleanQuestion(/** @type {any} */ q) {
  const question = String(q.question ?? "").trim();
  const keyFacts = (q.keyFacts ?? []).map((/** @type {string} */ f) => String(f).trim()).filter(Boolean);
  if (!question || keyFacts.length < 1 || keyFacts.length > 4) return null;
  return { type: q.type, question, keyFacts, evidence: q.evidence };
}
/**
 * The model names each quote's fact by its 1-based number in keyFacts (a compact reply). This maps the number back
 * to the fact text, so verifyEvidence still receives the fact text. An entry whose number is not an integer or does
 * not point to a key fact is dropped and logged.
 * @param {any} item a raw model question (keyFacts before cleaning, so the numbers match what the model saw)
 * @param {(label: string, reason: string, raw: string) => void} [log]
 * @returns {{ fact: string, quote: string }[]}
 */
export function mapEvidenceFacts(item, log) {
  const facts = (Array.isArray(item?.keyFacts) ? item.keyFacts : []).map((/** @type {unknown} */ f) => String(f ?? "").trim());
  const out = [];
  for (const e of Array.isArray(item?.evidence) ? item.evidence : []) {
    const n = e?.fact;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > facts.length || !facts[n - 1] || typeof e?.quote !== "string") {
      log?.("tests.evidence", "evidence fact number does not point to a key fact", JSON.stringify(e ?? null));
      continue;
    }
    out.push({ fact: facts[n - 1], quote: e.quote });
  }
  return out;
}
const noteOf = (/** @type {any} */ q) => `[${q.type}] ${q.question} (facts: ${q.keyFacts.join("; ")})`;
const countOf = (/** @type {any[]} */ list, /** @type {string} */ t) => list.filter((q) => q.type === t).length;
const missingOf = (/** @type {any[]} */ accepted) => Object.fromEntries(QUESTION_TYPES.map((t) => [t, PER_TYPE - countOf(accepted, t)]));
/** The error for a set that could not be completed. */
function gapError(/** @type {any[]} */ accepted, /** @type {string} */ lastError) {
  const m = missingOf(accepted);
  const gaps = QUESTION_TYPES.filter((t) => m[t] > 0).map((t) => `${t} x${m[t]}`).join(", ");
  return new Error(`Could not build a full set of ${TOTAL_QUESTIONS} questions (still missing: ${gaps})${lastError ? `. Last problem: ${lastError}` : ""}`);
}
/** Text for the "Last problem" part: timeouts and aborts all read "out of time budget". */
function failureText(/** @type {any} */ err, /** @type {AbortSignal | undefined} */ signal) {
  if (signal?.aborted || /abort|timeout|timed out/i.test(`${err?.name ?? ""} ${err?.message ?? ""}`)) return OUT_OF_TIME;
  return String(err?.message ?? err);
}
const anySignal = (/** @type {(AbortSignal | undefined)[]} */ list) => {
  const real = /** @type {AbortSignal[]} */ (list.filter(Boolean));
  return real.length === 1 ? real[0] : AbortSignal.any(real);
};
/**
 * One generate + verify try for some types. Asks for `ask` candidates per missing question.
 * Candidates that pass every check fill the type's open slots; the rest of the passed ones are returned as spares.
 * Throws when the model returns nothing usable or there is no time for a call.
 */
async function runBatch(/** @type {any} */ o) {
  const { ask, accepted, spares, rejected, label, deadline, deps, signal, reserve } = o;
  const types = reserve ? o.reserveTypes : o.types;
  const callTimeout = () => deadline - Date.now() - CALL_MARGIN_MS;
  // A reserve batch asks for 1 question of types that are already full. Nothing is "missing"; whatever passes is a spare.
  const need = Object.fromEntries(types.map((/** @type {string} */ t) => [t, reserve ? 1 : PER_TYPE - countOf(accepted, t)]));
  const wanted = types.filter((/** @type {string} */ t) => need[t] > 0);
  if (wanted.length === 0) return { accepted: [], spares: [], notes: [] };
  const have = [...accepted, ...spares]; // the model must not repeat any of these, spares included
  const request = Object.fromEntries(wanted.map((/** @type {string} */ t) => [t, need[t] * ask]));
  if (signal.aborted) throw new Error(OUT_OF_TIME);
  const t1 = callTimeout();
  if (t1 < o.minCallMs) throw new Error(OUT_OF_TIME);
  const raw = await deps.generate({ label, request, accepted: have, rejected, timeoutMs: t1, signal });
  // Take only what was asked per type, and drop malformed or duplicated items.
  const seenQuestions = new Set(have.map((/** @type {any} */ q) => norm(q.question)));
  const seenFacts = new Set(have.flatMap((/** @type {any} */ q) => q.keyFacts.map(norm)));
  const room = Object.fromEntries(types.map((/** @type {string} */ t) => [t, (need[t] > 0 ? need[t] : 0) * ask]));
  const batchQuestions = new Set();
  const batchFacts = new Set();
  const fresh = [];
  for (const item of raw) {
    const q = cleanQuestion({ ...item, evidence: mapEvidenceFacts(item, deps.log) });
    if (!q) {
      deps.log?.(label, "question breaks the content rules", JSON.stringify(item));
      continue;
    }
    if (!Object.hasOwn(room, q.type) || room[q.type] <= 0) continue;
    if (
      seenQuestions.has(norm(q.question)) ||
      batchQuestions.has(norm(q.question)) ||
      q.keyFacts.some((/** @type {string} */ f) => seenFacts.has(norm(f)) || batchFacts.has(norm(f)))
    ) {
      deps.log?.(label, "duplicate question or key fact", JSON.stringify(q));
      continue;
    }
    if (new Set(q.keyFacts.map(norm)).size !== q.keyFacts.length) continue;
    room[q.type]--;
    batchQuestions.add(norm(q.question));
    q.keyFacts.forEach((/** @type {string} */ f) => batchFacts.add(norm(f)));
    fresh.push(q);
  }
  if (fresh.length === 0) throw new Error("the model returned no usable questions");
  if (signal.aborted) throw new Error(OUT_OF_TIME);
  const t2 = callTimeout();
  if (t2 < o.minCallMs) throw new Error(OUT_OF_TIME);
  const kept = await deps.verify(fresh, t2, signal);
  // `kept` passed alignment, support and dedupe. What fits the type's open slots is accepted; the rest are verified spares.
  if (reserve) return { accepted: [], spares: kept.filter((/** @type {any} */ q) => types.includes(q.type)), notes: [] };
  const stillNeed = { ...need };
  const taken = [];
  const extra = [];
  for (const q of kept) {
    if (stillNeed[q.type] > 0) {
      stillNeed[q.type]--;
      taken.push(q);
    } else extra.push(q);
  }
  const notes = fresh.filter((q) => !kept.includes(q) && stillNeed[q.type] > 0).map(noteOf);
  return { accepted: taken, spares: extra, notes };
}
/**
 * Merges results into the state in order. A question, or any key fact, already taken by an earlier question or
 * spare is dropped, using the same normalization as the per-batch dedupe. A dropped duplicate is never kept.
 * @param {{ accepted: any[], spares: any[] }} state
 * @param {{ accepted: any[], spares: any[] }[]} results
 * @returns {any[]} the dropped duplicates
 */
function mergeInto(state, results) {
  const seenQuestions = new Set([...state.accepted, ...state.spares].map((q) => norm(q.question)));
  const seenFacts = new Set([...state.accepted, ...state.spares].flatMap((q) => q.keyFacts.map(norm)));
  const dropped = [];
  const take = (/** @type {any} */ q, /** @type {any[]} */ into) => {
    if (seenQuestions.has(norm(q.question)) || q.keyFacts.some((/** @type {string} */ f) => seenFacts.has(norm(f)))) {
      dropped.push(q);
      return;
    }
    seenQuestions.add(norm(q.question));
    q.keyFacts.forEach((/** @type {string} */ f) => seenFacts.add(norm(f)));
    into.push(q);
  };
  for (const r of results) for (const q of r.accepted) take(q, state.accepted);
  for (const r of results) for (const q of r.spares) take(q, state.spares);
  // A spare of a type that lost its question to a duplicate drop fills that type's open slot.
  for (const t of QUESTION_TYPES) {
    while (countOf(state.accepted, t) < PER_TYPE) {
      const at = state.spares.findIndex((q) => q.type === t);
      if (at < 0) break;
      state.accepted.push(...state.spares.splice(at, 1));
    }
  }
  return dropped;
}
/**
 * Merges groups of accepted questions (no spares) with the same duplicate rule. Kept for callers that only need the merge.
 * @param {any[][]} groups
 * @returns {{ accepted: any[], dropped: any[] }}
 */
export function mergeGroups(groups) {
  const state = { accepted: /** @type {any[]} */ ([]), spares: /** @type {any[]} */ ([]) };
  const dropped = mergeInto(state, groups.map((g) => ({ accepted: g, spares: [] })));
  return { accepted: state.accepted, dropped };
}
/**
 * Fills each empty slot with a verified spare of another type. A spare is usable only when its own type already has
 * its 2 questions, and a type never ends with more than MAX_PER_TYPE. Returns null when 12 questions cannot be reached.
 * @param {any[]} accepted
 * @param {any[]} spares
 * @returns {{ questions: any[], backfill: { slotType: string, question: any }[] } | null}
 */
export function backfillSlots(accepted, spares) {
  const slots = QUESTION_TYPES.flatMap((t) => Array.from({ length: Math.max(0, PER_TYPE - countOf(accepted, t)) }, () => t));
  if (slots.length === 0) return { questions: [...accepted], backfill: [] };
  const used = /** @type {any[]} */ ([]);
  for (const t of QUESTION_TYPES) {
    // At most MAX_PER_TYPE - PER_TYPE (one) spare per type, and only for a type that is already full.
    if (countOf(accepted, t) < PER_TYPE) continue;
    const spare = spares.find((q) => q.type === t);
    if (spare && used.length < slots.length && countOf(accepted, t) + 1 <= MAX_PER_TYPE) used.push(spare);
  }
  if (used.length < slots.length) return null;
  const backfill = slots.map((slotType, i) => ({ slotType, question: used[i] }));
  return { questions: [...accepted, ...used.slice(0, slots.length)], backfill };
}
const countsOf = (/** @type {any[]} */ qs) => Object.fromEntries(QUESTION_TYPES.map((t) => [t, countOf(qs, t)]));
/**
 * @param {{
 *   deadline: number,
 *   signal?: AbortSignal,
 *   abort?: () => void,
 *   generate: (a: { label: string, request: Record<string, number>, accepted: any[], rejected: string[], timeoutMs: number, signal: AbortSignal }) => Promise<any[]>,
 *   verify: (candidates: any[], timeoutMs: number, signal: AbortSignal) => Promise<any[]>,
 *   isFatal?: (err: unknown) => boolean,
 *   log?: (label: string, reason: string, raw: string) => void,
 *   minTopupMs?: number, minCallMs?: number, graceMs?: number,
 * }} deps
 * `deadline` is an absolute time (ms). generate returns the model's raw questions; verify returns the candidates it keeps.
 * Resolves with the 12 questions and the backfill record (empty when no slot was backfilled).
 */
export async function buildQuestionSet(deps) {
  const { deadline } = deps;
  const minTopupMs = deps.minTopupMs ?? MIN_TOPUP_MS;
  const minCallMs = deps.minCallMs ?? MIN_CALL_MS;
  const graceMs = deps.graceMs ?? GRACE_MS;
  const own = new AbortController(); // aborted by the deadline timer
  const signal = anySignal([deps.signal, own.signal]);
  const state = {
    accepted: /** @type {any[]} */ ([]),
    spares: /** @type {any[]} */ ([]),
    pool: /** @type {any[]} */ ([]), // everything groups returned so far, for the deadline error
    lastError: "",
  };
  const snapshot = () => (state.accepted.length ? state.accepted : state.pool);
  const rejected = /** @type {string[]} */ ([]);
  /** Runs jobs at the same time. A fatal error aborts the siblings and is thrown at once; other failures are collected. */
  const runGroups = (/** @type {((s: AbortSignal) => Promise<any>)[]} */ jobs) => {
    const siblings = new AbortController();
    const groupSignal = anySignal([signal, siblings.signal]);
    return new Promise((resolve, reject) => {
      const results = /** @type {any[]} */ (new Array(jobs.length));
      let pending = jobs.length;
      jobs.forEach((job, i) => {
        job(groupSignal)
          .then(
            (value) => {
              results[i] = { status: "fulfilled", value };
              state.pool.push(...value.accepted, ...value.spares);
            },
            (err) => {
              if (deps.isFatal?.(err)) {
                siblings.abort();
                reject(err);
              } else results[i] = { status: "rejected", reason: err };
            },
          )
          .finally(() => {
            if (--pending === 0) resolve(results);
          });
      });
    });
  };
  /** Runs one try over some groups of types at the same time and merges what they return. */
  const runTry = async (
    /** @type {number} */ attempt,
    /** @type {string[][]} */ groups,
    /** @type {number[]} */ ids,
    /** @type {number} */ ask,
    /** @type {string[]} */ reserveTypes = [],
  ) => {
    const jobs = groups.map((types, k) => (/** @type {AbortSignal} */ groupSignal) =>
      runBatch({
        types, ask, accepted: state.accepted, spares: state.spares, rejected,
        label: `tests.generate#${attempt}.${ids[k] + 1}`, deadline, deps, signal: groupSignal, minCallMs,
      }),
    );
    // The reserve group runs next to the normal groups, with the same checks, deadline, abort and fatal handling.
    if (reserveTypes.length) {
      jobs.push((/** @type {AbortSignal} */ groupSignal) =>
        runBatch({
          reserve: true, reserveTypes, ask: 1, accepted: state.accepted, spares: state.spares, rejected,
          label: `tests.generate#${attempt}.reserve`, deadline, deps, signal: groupSignal, minCallMs,
        }),
      );
    }
    const results = await runGroups(jobs);
    const fulfilled = [];
    results.forEach((r, i) => {
      if (r?.status === "fulfilled") {
        fulfilled.push(r.value);
        rejected.push(...r.value.notes);
      } else if (r) {
        const text = failureText(r.reason, signal);
        // A failed reserve group only means fewer spares: it does not change the "Last problem" text.
        if (i < groups.length) state.lastError = text;
        deps.log?.("tests.group-failed", text, String(attempt));
      }
    });
    for (const q of mergeInto(state, fulfilled)) {
      deps.log?.("tests.merge", "duplicate question or key fact across groups", JSON.stringify(q));
      rejected.push(noteOf(q));
    }
  };
  const run = async () => {
    // 1 and 2. First pass: every group at the same time, then merge.
    await runTry(1, TYPE_GROUPS, TYPE_GROUPS.map((_, i) => i), 1);
    // 3. Top-up tries: only the missing types, split over the same groups, again at the same time.
    for (let attempt = 2; attempt <= MAX_TRIES; attempt++) {
      const missing = missingOf(state.accepted);
      if (QUESTION_TYPES.every((t) => missing[t] <= 0)) break;
      if (signal.aborted) {
        state.lastError = OUT_OF_TIME;
        break;
      }
      if (deadline - Date.now() < minTopupMs) {
        state.lastError = state.lastError || OUT_OF_TIME;
        break;
      }
      const ids = [];
      const groups = [];
      TYPE_GROUPS.forEach((g, i) => {
        const types = g.filter((t) => missing[t] > 0);
        if (types.length) {
          groups.push(types);
          ids.push(i);
        }
      });
      // Only the first top-up gets a reserve group: up to 3 types that already have their 2 questions, in type order.
      const reserveTypes = attempt === 2 ? QUESTION_TYPES.filter((t) => missing[t] <= 0).slice(0, RESERVE_TYPES) : [];
      await runTry(attempt, groups, ids, SPARE, reserveTypes);
    }
    // 4. Backfill empty slots from verified spares.
    const complete = QUESTION_TYPES.every((t) => countOf(state.accepted, t) >= PER_TYPE);
    if (complete) return { questions: state.accepted, backfill: [] };
    const filled = backfillSlots(state.accepted, state.spares);
    if (!filled) {
      const err = gapError(state.accepted, state.lastError);
      if (signal.aborted || Date.now() >= deadline) /** @type {any} */ (err).timedOut = true;
      throw err;
    }
    const counts = countsOf(filled.questions);
    deps.log?.(
      "tests.backfill",
      `backfilled ${filled.backfill.length} slot(s)`,
      JSON.stringify({
        counts,
        zero: QUESTION_TYPES.filter((t) => counts[t] === 0),
        slots: filled.backfill.map((b) => ({ slotType: b.slotType, filledBy: b.question.type, question: b.question.question })),
      }),
    );
    return filled;
  };
  // 5. The deadline: abort every model call, give the builder a short grace period (backfill needs no model call),
  // then answer with the normal error instead of letting the platform cut the request.
  let timer;
  let graceTimer;
  const deadlineHit = new Promise((_, reject) => {
    timer = setTimeout(() => {
      own.abort();
      deps.abort?.();
      graceTimer = setTimeout(() => {
        const err = gapError(snapshot(), OUT_OF_TIME);
        /** @type {any} */ (err).timedOut = true;
        reject(err);
      }, graceMs);
    }, Math.max(0, deadline - Date.now()));
  });
  try {
    return await Promise.race([run(), deadlineHit]);
  } finally {
    clearTimeout(timer);
    clearTimeout(graceTimer);
  }
}
/**
 * Route-wide deadline: one timer that starts when the request starts and aborts everything when it fires.
 * @param {number} budgetMs
 * @returns {{ deadline: number, signal: AbortSignal, abort: () => void, dispose: () => void }}
 */
export function createDeadline(budgetMs) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), budgetMs);
  return { deadline: Date.now() + budgetMs, signal: ctl.signal, abort: () => ctl.abort(), dispose: () => clearTimeout(timer) };
}
/** The status and JSON body for a failed build: 504 with the fixed message past the deadline, else 502 with the error text. */
export function failureResponse(/** @type {any} */ err) {
  if (err?.timedOut) return { status: 504, body: { error: DEADLINE_MESSAGE } };
  return { status: 502, body: { error: String(err?.message ?? err) } };
}
