import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEADLINE_MESSAGE, MAX_PER_TYPE, PER_TYPE, QUESTION_TYPES, TYPE_GROUPS, backfillSlots, buildQuestionSet, cleanQuestion,
  createDeadline, failureResponse, mapEvidenceFacts, mergeGroups,
} from "../lib/question-set.mjs";
import { verifyEvidence } from "../lib/evidence.mjs";
import { assignHalves } from "../lib/halves.mjs";

// Mocked model calls with fictional data (the "zorb" tool). Delays are short so the tests stay fast.
/** Waits `ms`, or rejects with an AbortError as soon as the signal aborts. The timer is unref'd so a call left hanging does not hold the process. */
const wait = (ms, signal) =>
  new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
    const t = setTimeout(resolve, ms);
    t.unref();
    signal?.addEventListener("abort", () => (clearTimeout(t), reject(Object.assign(new Error("aborted"), { name: "AbortError" }))), { once: true });
  });
let uid = 0;
/** n fictional questions of a type, each with its own key fact. `bad` marks them for the verify mock to drop. */
const make = (type, n, bad = false) =>
  Array.from({ length: n }, () => {
    const id = ++uid;
    return { type, question: `How does zorb ${type} thing ${id} ${bad ? "BAD" : ""} work?`, keyFacts: [`zorb ${type} fact ${id}`], evidence: [] };
  });
const isBad = (q) => q.question.includes("BAD");
/** A generate mock that returns what was asked. `shape(type, n, label)` can return other questions. */
function mockGenerate({ delay = 0, calls = [], shape } = {}) {
  return async (a) => {
    const rec = { ...a, startedAt: Date.now() };
    calls.push(rec);
    await wait(typeof delay === "function" ? delay(a) : delay, a.signal);
    rec.endedAt = Date.now();
    return Object.entries(a.request).flatMap(([type, n]) => (shape ? shape(type, n, a.label) : make(type, n)));
  };
}
/** A verify mock that keeps everything except questions marked BAD. */
const verifyMock = ({ delay = 0, calls = [] } = {}) => async (cands, timeoutMs, signal) => {
  const rec = { startedAt: Date.now(), timeoutMs, n: cands.length };
  calls.push(rec);
  await wait(delay, signal);
  rec.endedAt = Date.now();
  return cands.filter((q) => !isBad(q));
};
const count = (qs, t) => qs.filter((q) => q.type === t).length;
const perType = (qs) => Object.fromEntries(QUESTION_TYPES.map((t) => [t, count(qs, t)]));
const base = (extra = {}) => ({ deadline: Date.now() + 8_000, minTopupMs: 200, minCallMs: 1, generate: mockGenerate(), verify: verifyMock(), ...extra });

test("the six types are split into three groups of two", () => {
  assert.deepEqual(TYPE_GROUPS, [["setup", "everyday"], ["config", "errors"], ["limits", "trap"]]);
});

test("the first pass makes three generate calls, one per group, each asking for exactly 2 candidates per type", async () => {
  const gen = [];
  const ver = [];
  const out = await buildQuestionSet(base({ generate: mockGenerate({ calls: gen }), verify: verifyMock({ calls: ver }) }));
  assert.equal(out.questions.length, 12);
  assert.deepEqual(out.backfill, []);
  assert.equal(gen.length, 3);
  assert.equal(ver.length, 3);
  assert.deepEqual(gen.map((c) => c.request), [{ setup: 2, everyday: 2 }, { config: 2, errors: 2 }, { limits: 2, trap: 2 }]);
  assert.deepEqual(gen.map((c) => c.label), ["tests.generate#1.1", "tests.generate#1.2", "tests.generate#1.3"]);
});

test("the groups run at the same time: total time is near the slowest group, not the sum", async () => {
  const gen = [];
  const t0 = Date.now();
  await buildQuestionSet(base({ generate: mockGenerate({ delay: 150, calls: gen }), verify: verifyMock({ delay: 80 }) }));
  const elapsed = Date.now() - t0;
  assert.ok(Math.max(...gen.map((c) => c.startedAt)) - Math.min(...gen.map((c) => c.startedAt)) < 40, "all generate calls start together");
  assert.ok(elapsed < 330, `took ${elapsed} ms (sequential would be 3 x 230 = 690)`); // 150 + 80 plus slack
});

test("each group verifies as soon as its own generation finishes", async () => {
  const gen = [];
  const ver = [];
  await buildQuestionSet(base({ generate: mockGenerate({ calls: gen, delay: (a) => (a.request.setup ? 30 : 300) }), verify: verifyMock({ calls: ver, delay: 10 }) }));
  assert.ok(Math.min(...ver.map((c) => c.startedAt)) < Math.max(...gen.map((c) => c.endedAt)) - 100);
});

test("a top-up for types missing in two different groups runs those groups at the same time and keeps earlier questions", async () => {
  const gen = [];
  let first;
  const out = await buildQuestionSet(
    base({
      generate: mockGenerate({
        calls: gen,
        delay: (a) => (/#2/.test(a.label) ? 80 : 0),
        // first pass: setup (group 1) and limits (group 3) each lose one candidate
        shape: (type, n, label) => (/#1/.test(label) && (type === "setup" || type === "limits") ? make(type, 1).concat(make(type, 1, true)) : make(type, n)),
      }),
    }),
  );
  first = out.questions;
  assert.equal(out.questions.length, 12);
  assert.ok(Object.values(perType(first)).every((n) => n === PER_TYPE));
  const topUp = gen.filter((c) => /#2\.\d/.test(c.label)); // the normal top-up groups (the reserve group is tested below)
  assert.deepEqual(topUp.map((c) => c.label), ["tests.generate#2.1", "tests.generate#2.3"]); // the group with nothing missing is skipped
  assert.deepEqual(topUp.map((c) => c.request), [{ setup: 3 }, { limits: 3 }]);
  assert.ok(Math.abs(topUp[0].startedAt - topUp[1].startedAt) < 30, "the top-up groups start together");
  assert.ok(topUp[0].accepted.length >= 10, "each top-up group sees what is already accepted");
  assert.ok(first.every((q) => q.type !== "setup" || !isBad(q)));
});

test("a fatal error in one group rejects promptly and aborts the sibling groups", async () => {
  const fatal = Object.assign(new Error("bad key"), { fatal: true });
  const signals = [];
  const t0 = Date.now();
  await assert.rejects(
    buildQuestionSet(
      base({
        isFatal: (e) => e?.fatal === true,
        generate: async (a) => {
          signals.push(a.signal);
          if (a.request.config) {
            await wait(30, a.signal);
            throw fatal;
          }
          await wait(5_000, a.signal); // would hang for 5 s without the abort
          return [];
        },
      }),
    ),
    (err) => err === fatal,
  );
  assert.ok(Date.now() - t0 < 400, "rejected right away");
  assert.equal(signals.length, 3);
  assert.deepEqual(signals.map((s) => s.aborted), [true, true, true]);
});

test("a verified spare beyond the need is kept; limits missing one is backfilled from it", async () => {
  const log = [];
  const out = await buildQuestionSet(
    base({
      log: (l, r, raw) => log.push([l, r, raw]),
      generate: mockGenerate({
        shape: (type, n, label) => {
          if (/#1/.test(label) && (type === "setup" || type === "limits")) return make(type, 1).concat(make(type, 1, true)); // one each passes
          if (type === "limits") return make(type, n, true); // every limits candidate in a top-up fails
          return make(type, n); // setup top-up: 3 good candidates, 1 fills the slot, 2 are verified spares
        },
      }),
    }),
  );
  assert.equal(out.questions.length, 12);
  assert.equal(count(out.questions, "limits"), 1);
  assert.equal(count(out.questions, "setup"), 3);
  assert.equal(out.questions.filter((q) => isBad(q)).length, 0);
  assert.equal(out.backfill.length, 1);
  assert.equal(out.backfill[0].slotType, "limits");
  assert.equal(out.backfill[0].question.type, "setup");
  assert.ok(out.questions.includes(out.backfill[0].question));
  const entry = log.find((l) => l[0] === "tests.backfill");
  assert.ok(entry);
  const info = JSON.parse(entry[2]);
  assert.equal(info.counts.setup, 3);
  assert.equal(info.counts.limits, 1);
  assert.deepEqual(info.zero, []);
  assert.deepEqual(info.slots.map((s) => [s.slotType, s.filledBy]), [["limits", "setup"]]);
});

test("a type with no passed candidate may have 0, and the log records it", async () => {
  const log = [];
  const out = await buildQuestionSet(
    base({
      log: (l, r, raw) => log.push([l, r, raw]),
      generate: mockGenerate({
        shape: (type, n, label) => {
          if (type === "setup") return make(type, n, true); // never passes
          if (/#1/.test(label) && (type === "config" || type === "errors")) return make(type, 1).concat(make(type, 1, true));
          return make(type, n);
        },
      }),
    }),
  );
  assert.equal(out.questions.length, 12);
  assert.equal(count(out.questions, "setup"), 0);
  assert.ok(Object.values(perType(out.questions)).every((n) => n <= MAX_PER_TYPE));
  assert.deepEqual(out.backfill.map((b) => b.slotType), ["setup", "setup"]);
  assert.ok(out.backfill.every((b) => b.question.type !== "setup"));
  assert.equal(out.questions.length - count(out.questions, "setup"), 12);
  const info = JSON.parse(log.find((l) => l[0] === "tests.backfill")[2]);
  assert.deepEqual(info.zero, ["setup"]);
});

test("backfill never gives a type more than 3 questions", () => {
  const accepted = QUESTION_TYPES.slice(1).flatMap((t) => make(t, 2)); // setup has none: 2 empty slots
  const spares = [...make("everyday", 3), ...make("config", 1)];
  const out = backfillSlots(accepted, spares);
  assert.equal(out.questions.length, 12);
  assert.ok(Object.values(perType(out.questions)).every((n) => n <= MAX_PER_TYPE));
  assert.deepEqual(out.backfill.map((b) => b.question.type), ["everyday", "config"]); // one spare per type, not three everyday
  // Only one usable spare for two slots: not enough.
  assert.equal(backfillSlots(accepted, make("everyday", 3)), null);
  // A spare whose own type is not full is not used for another type.
  const short = [...make("setup", 1), ...QUESTION_TYPES.slice(1).flatMap((t) => make(t, 2))]; // setup has 1
  assert.equal(backfillSlots(short, make("setup", 2))?.questions.length, undefined);
});

test("fewer than 12 checked candidates: the normal JSON error", async () => {
  await assert.rejects(
    // setup never passes and the reserve group's candidates fail verification too, so there is nothing to backfill with
    buildQuestionSet(base({ generate: mockGenerate({ shape: (type, n, label) => (type === "setup" || /reserve$/.test(label) ? make(type, n, true) : make(type, n)) }) })),
    (err) => {
      assert.match(err.message, /^Could not build a full set of 12 questions \(still missing: setup x2\)/);
      assert.notEqual(err.timedOut, true);
      assert.equal(failureResponse(err).status, 502);
      return true;
    },
  );
});

test("a duplicate that failed dedupe is never used for backfill", async () => {
  let taken = "";
  await assert.rejects(
    buildQuestionSet(
      base({
        generate: mockGenerate({
          shape: (type, n, label) => {
            if (/#1/.test(label)) {
              const made = type === "limits" ? make(type, 1).concat(make(type, 1, true)) : make(type, n);
              if (type === "setup") taken = made[0].keyFacts[0];
              return made;
            }
            // top-ups: the candidates repeat the key fact of an accepted question, so dedupe drops them
            return make(type, n).map((q) => ({ ...q, keyFacts: [taken] }));
          },
        }),
      }),
    ),
    /still missing: limits x1/,
  );
});

test("a top-up is skipped when there is not enough time left for a generate and a verify call", async () => {
  const gen = [];
  await assert.rejects(
    buildQuestionSet(base({
      deadline: Date.now() + 2_500,
      minTopupMs: 4_000,
      generate: mockGenerate({ calls: gen, shape: (type, n) => (type === "trap" ? make(type, 1).concat(make(type, 1, true)) : make(type, n)) }),
    })),
    (err) => {
      assert.match(err.message, /still missing: trap x1/);
      assert.match(err.message, /out of time budget/);
      return true;
    },
  );
  assert.equal(gen.length, 3, "only the three first-pass calls were made");
});

test("every model call gets the time left, and none starts with too little", async () => {
  const start = Date.now();
  const deadline = start + 3_000;
  const seen = [];
  await buildQuestionSet(base({
    deadline,
    generate: async (a) => (seen.push(a.timeoutMs), Object.entries(a.request).flatMap(([t, n]) => make(t, n))),
    verify: async (c, ms) => (seen.push(ms), c),
  }));
  assert.equal(seen.length, 6);
  for (const ms of seen) assert.ok(ms > 0 && ms <= deadline - start, `timeout ${ms}`);
  const calls = [];
  await assert.rejects(buildQuestionSet({ deadline: Date.now() + 200, generate: async () => (calls.push(1), []), verify: async (c) => c }), /^Error: Could not build a full set of 12 questions/);
  assert.equal(calls.length, 0);
});

test("past the deadline the route answers the JSON 504, and in-flight model calls receive the abort", async () => {
  const budget = 1_200;
  const dl = createDeadline(budget);
  const t0 = Date.now();
  const sawAbort = [];
  let err;
  try {
    await buildQuestionSet(base({
      deadline: dl.deadline,
      signal: dl.signal,
      abort: dl.abort,
      generate: async (a) => {
        try {
          await wait(5_000, a.signal); // a model call that never finishes in time
        } catch (e) {
          sawAbort.push(a.signal.aborted);
          throw e;
        }
        return [];
      },
    }));
  } catch (e) {
    err = e;
  } finally {
    dl.dispose();
  }
  const elapsed = Date.now() - t0;
  assert.ok(err, "it rejects");
  assert.ok(elapsed >= budget - 30 && elapsed < budget + 250, `answered after ${elapsed} ms`);
  assert.deepEqual(sawAbort, [true, true, true]); // every in-flight call got the abort
  assert.equal(dl.signal.aborted, true); // the route's controller was aborted too
  assert.equal(err.timedOut, true);
  assert.deepEqual(failureResponse(err), {
    status: 504,
    body: { error: "Could not build a full set of 12 questions. Last problem: out of time budget" },
  });
  assert.equal(DEADLINE_MESSAGE, "Could not build a full set of 12 questions. Last problem: out of time budget");
});

test("when the deadline hits but 12 questions can be backfilled, the set is returned within the grace period", async () => {
  const budget = 1_200;
  const t0 = Date.now();
  const out = await buildQuestionSet(base({
    deadline: t0 + budget,
    generate: mockGenerate({
      shape: (type, n, label) => {
        if (/#1/.test(label) && (type === "setup" || type === "limits")) return make(type, 1).concat(make(type, 1, true));
        if (type === "limits") return make(type, n, true);
        return make(type, n);
      },
      delay: (a) => (/#3/.test(a.label) ? 5_000 : 0), // the last top-up hangs until the deadline aborts it
    }),
  }));
  const elapsed = Date.now() - t0;
  assert.equal(out.questions.length, 12);
  assert.equal(out.backfill.length, 1);
  assert.ok(elapsed >= budget - 30 && elapsed < budget + 400, `returned after ${elapsed} ms`);
});

test("one failing group does not stop the others, and top-ups fill the rest", async () => {
  let failOnce = true;
  const out = await buildQuestionSet(base({
    generate: async (a) => {
      if (a.request.config && failOnce) {
        failOnce = false;
        throw new Error("model hiccup");
      }
      return Object.entries(a.request).flatMap(([t, n]) => make(t, n));
    },
  }));
  assert.equal(out.questions.length, 12);
});

test("every call from all groups reaches the shared usage meter", async () => {
  const meter = { calls: 0, tokens: 0 };
  const add = (n) => ((meter.calls += 1), (meter.tokens += n));
  await buildQuestionSet(base({
    generate: async (a) => (await wait(20), add(100), Object.entries(a.request).flatMap(([t, n]) => make(t, n))),
    verify: async (c) => (await wait(10), add(10), c),
  }));
  assert.equal(meter.calls, 6); // 3 generate + 3 verify, all counted although they overlap
  assert.equal(meter.tokens, 330);
});

test("mergeGroups removes duplicates with the same normalization", () => {
  const a = { type: "setup", question: "How does Zorb start?", keyFacts: ["zorb start"] };
  const dupQuestion = { type: "limits", question: "  how does   zorb START? ", keyFacts: ["other fact"] };
  const dupFact = { type: "trap", question: "A different question", keyFacts: ["Zorb  Start"] };
  const fine = { type: "errors", question: "Why does zorb fail?", keyFacts: ["it needs a key"] };
  const { accepted, dropped } = mergeGroups([[a], [dupQuestion, dupFact, fine]]);
  assert.deepEqual(accepted, [a, fine]);
  assert.deepEqual(dropped, [dupQuestion, dupFact]);
});

test("cleanQuestion keeps the 1 to 4 fact rule", () => {
  assert.equal(cleanQuestion({ type: "setup", question: " Q ", keyFacts: [" a "], evidence: [] }).keyFacts[0], "a");
  assert.equal(cleanQuestion({ type: "setup", question: "Q", keyFacts: [] }), null);
  assert.equal(cleanQuestion({ type: "setup", question: "Q", keyFacts: ["1", "2", "3", "4", "5"] }), null);
});

// ── Evidence fact numbers ─────────────────────────────────────────────────────
test("an evidence entry's fact number is mapped to the key fact text before verifyEvidence", () => {
  const logs = [];
  const item = {
    keyFacts: ["zorb stop", "  Zorb keeps its cache in .zorb "],
    evidence: [
      { fact: 2, quote: "Zorb stores its cache in the .zorb folder." },
      { fact: 1, quote: "Run zorb stop to stop the daemon." },
      { fact: 0, quote: "zero is not a fact number" },
      { fact: 3, quote: "past the end of keyFacts" },
      { fact: 1.5, quote: "not an integer" },
      { fact: "2", quote: "a string is not a number" },
    ],
  };
  const mapped = mapEvidenceFacts(item, (...a) => logs.push(a));
  assert.deepEqual(mapped, [
    { fact: "Zorb keeps its cache in .zorb", quote: "Zorb stores its cache in the .zorb folder." },
    { fact: "zorb stop", quote: "Run zorb stop to stop the daemon." },
  ]);
  assert.equal(logs.length, 4);
  assert.ok(logs.every((l) => l[0] === "tests.evidence"));
  // verifyEvidence gets the fact text, exactly as before.
  const doc = "Run zorb stop to stop the daemon. Zorb stores its cache in the .zorb folder.";
  const r = verifyEvidence(doc, ["zorb stop", "Zorb keeps its cache in .zorb"], mapped);
  assert.equal(r.evidence.length, 2);
  assert.equal(r.evidence[1].quote, "Zorb stores its cache in the .zorb folder.");
});

test("the question set maps evidence numbers while building", async () => {
  const seen = [];
  await buildQuestionSet(base({
    generate: async (a) =>
      Object.entries(a.request).flatMap(([t, n]) =>
        make(t, n).map((q) => ({ ...q, evidence: [{ fact: 1, quote: "q one" }, { fact: 0, quote: "x" }] })),
      ),
    verify: async (cands) => (seen.push(...cands), cands),
  }));
  assert.ok(seen.length >= 12);
  assert.ok(seen.every((q) => q.evidence.length === 1 && q.evidence[0].fact === q.keyFacts[0]));
});

// ── Reserve group (first top-up only) ─────────────────────────────────────────
/** First pass: every type passes 2 except limits (1). Top-ups for limits never pass. The reserve reply is `reserve(type, n)`. */
const limitsShort = (reserve = (type, n) => make(type, n)) => (type, n, label) => {
  if (/\.reserve$/.test(label)) return reserve(type, n);
  if (/#1/.test(label)) return type === "limits" ? make(type, 1).concat(make(type, 1, true)) : make(type, n);
  return type === "limits" ? make(type, n, true) : make(type, n);
};

test("a reserve group runs next to the first top-up; its valid setup question fills the limits slot", async () => {
  const gen = [];
  const out = await buildQuestionSet(base({ generate: mockGenerate({ calls: gen, shape: limitsShort() }) }));
  assert.equal(out.questions.length, 12);
  assert.equal(count(out.questions, "setup"), 3);
  assert.equal(count(out.questions, "limits"), 1);
  assert.deepEqual(out.backfill.map((b) => [b.slotType, b.question.type]), [["limits", "setup"]]);
  const halves = assignHalves(out.questions, QUESTION_TYPES);
  assert.equal(halves.filter((h) => h.half === "lesson").length, 6);
  assert.equal(halves.filter((h) => h.half === "hidden").length, 6);
  // One reserve call only, started with the first top-up, for the first three full types.
  const reserve = gen.filter((c) => /reserve$/.test(c.label));
  assert.equal(reserve.length, 1);
  assert.equal(reserve[0].label, "tests.generate#2.reserve");
  assert.deepEqual(reserve[0].request, { setup: 1, everyday: 1, config: 1 });
  const topUp = gen.find((c) => c.label === "tests.generate#2.3");
  assert.ok(Math.abs(reserve[0].startedAt - topUp.startedAt) < 30, "the reserve group starts together with the top-up groups");
  assert.equal(gen.filter((c) => /#3/.test(c.label)).length, 1); // the second top-up has no reserve
});

test("a reserve candidate that duplicates an accepted question or fails verification is never used", async () => {
  let taken = "";
  await assert.rejects(
    buildQuestionSet(base({ generate: mockGenerate({ shape: (type, n, label) => {
      const out = limitsShort((t, k) => make(t, k).map((q) => ({ ...q, keyFacts: [taken] })))(type, n, label); // reserve repeats a taken fact
      if (type === "setup" && /#1/.test(label)) taken = out[0].keyFacts[0];
      return out;
    } }) })),
    /still missing: limits x1/,
  );
  await assert.rejects(
    buildQuestionSet(base({ generate: mockGenerate({ shape: limitsShort((t, k) => make(t, k, true)) }) })), // reserve fails verification
    /still missing: limits x1/,
  );
});

test("a complete first pass makes no reserve call", async () => {
  const gen = [];
  await buildQuestionSet(base({ generate: mockGenerate({ calls: gen }) }));
  assert.equal(gen.length, 3);
  assert.ok(gen.every((c) => !/reserve/.test(c.label)));
});

test("when the normal top-up fills every missing slot, no reserve question is added", async () => {
  const out = await buildQuestionSet(base({ generate: mockGenerate({ shape: (type, n, label) => (/#1/.test(label) && type === "limits" ? make(type, 1).concat(make(type, 1, true)) : make(type, n)) }) }));
  assert.equal(out.questions.length, 12);
  assert.deepEqual(out.backfill, []);
  assert.ok(Object.values(perType(out.questions)).every((n) => n === 2));
});

test("a fatal error in the reserve group aborts the other groups, and a fatal error in another group aborts the reserve group", async () => {
  const fatal = Object.assign(new Error("bad key"), { fatal: true });
  const run = (failing) => {
    const signals = {};
    const promise = buildQuestionSet(base({
      isFatal: (e) => e?.fatal === true,
      generate: async (a) => {
        if (!/#2/.test(a.label)) return Object.entries(a.request).flatMap(([t, n]) => (t === "limits" ? make(t, 1).concat(make(t, 1, true)) : make(t, n)));
        signals[a.label] = a.signal;
        if (a.label === failing) {
          await wait(30, a.signal);
          throw fatal;
        }
        await wait(5_000, a.signal); // would hang without the abort
        return [];
      },
    }));
    return promise.then(() => assert.fail("should reject"), (err) => ({ err, signals }));
  };
  for (const failing of ["tests.generate#2.reserve", "tests.generate#2.3"]) {
    const t0 = Date.now();
    const { err, signals } = await run(failing);
    assert.equal(err, fatal);
    assert.ok(Date.now() - t0 < 400, `${failing} rejected right away`);
    assert.deepEqual(Object.keys(signals).sort(), ["tests.generate#2.3", "tests.generate#2.reserve"]);
    assert.ok(Object.values(signals).every((sig) => sig.aborted), "both groups were aborted");
  }
});

test("the usage meter counts the reserve generate and verify calls", async () => {
  const meter = { calls: 0, reserveGenerate: 0, reserveVerify: 0 };
  let reserveVerifies = 0;
  await buildQuestionSet(base({
    generate: async (a) => {
      meter.calls++;
      if (/reserve$/.test(a.label)) meter.reserveGenerate++;
      return Object.entries(a.request).flatMap(([t, n]) => limitsShort()(t, n, a.label));
    },
    verify: async (c) => {
      meter.calls++;
      if (c.every((q) => ["setup", "everyday", "config"].includes(q.type)) && c.length === 3) meter.reserveVerify++; // the reserve batch: one question each for three types
      return c.filter((q) => !isBad(q));
    },
  }));
  assert.equal(meter.reserveGenerate, 1);
  assert.equal(meter.reserveVerify, 1);
  assert.equal(meter.calls, 12); // 3+3 first pass, 2+2 first top-up with the reserve, 1+1 second top-up
});
