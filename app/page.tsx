"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CURATED_MODELS, DEFAULT_MODEL_KEY, formatRates, type ModelKey } from "@/lib/cost.mjs";
import { leakCheck, type LeakResult } from "@/lib/leak-check.mjs";
import type {
  AnswerResponse,
  GradeResponse,
  LessonResponse,
  Question,
  TestsResponse,
  Usage,
} from "@/types";
import { addUsage, clearPendingRun, readPendingRun, type QResult, type RunData } from "@/lib/saved-run";
import AuthBar from "./components/AuthBar";
import RunCostCard from "./components/RunCostCard";
import SaveRun from "./components/SaveRun";
import styles from "./page.module.css";

// ── Types ─────────────────────────────────────────────────────────────────────

type Phase = "tests" | "before" | "lesson" | "after" | "done";
type ErrorKind = "url" | "fetch" | "throttled" | "timeout" | "network" | "other";

interface RunError {
  kind: ErrorKind;
  phase: Phase;
  message: string;
}

class ApiError extends Error {
  constructor(
    message: string,
    public kind: ErrorKind,
    public status?: number
  ) {
    super(message);
  }
}

// ── API ───────────────────────────────────────────────────────────────────────

// Request bodies go out as {"payload": base64(JSON)}; see lib/payload.ts.
function toBase64(text: string): string {
  let binary = "";
  new TextEncoder().encode(text).forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

const THROTTLE_RE = /too many requests|throttl|rate exceeded|rate limit/i;
const MAX_THROTTLE_RETRIES = 3;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function postOnce<T>(path: string, body: unknown): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload: toBase64(JSON.stringify(body)) }),
      signal: AbortSignal.timeout(100_000),
    });
  } catch (err) {
    if ((err as Error).name === "TimeoutError") {
      throw new ApiError("The server took too long to respond.", "timeout");
    }
    throw new ApiError("Could not reach the server. Check your connection.", "network");
  }
  const text = await resp.text();
  let data: { error?: string } | null = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Non-JSON body, for example a gateway timeout page.
  }
  if (resp.ok && data) return data as T;

  const message = data?.error ?? `HTTP ${resp.status}`;
  if (resp.status === 429 || THROTTLE_RE.test(message)) {
    throw new ApiError(message, "throttled", resp.status);
  }
  if (resp.status === 504 || resp.status === 503 || /timed out/i.test(message)) {
    throw new ApiError(data?.error ?? "The request timed out.", "timeout", resp.status);
  }
  if (resp.status === 400 && /^Failed to fetch docs/i.test(message)) {
    throw new ApiError(message.replace(/^Failed to fetch docs:\s*/i, ""), "fetch", resp.status);
  }
  if (resp.status === 400 && /^Bad request/i.test(message)) {
    throw new ApiError(message.replace(/^Bad request:\s*/i, ""), "url", resp.status);
  }
  throw new ApiError(message, "other", resp.status);
}

/** Posts one request. Backs off and retries a few times when Bedrock throttles. */
async function post<T>(
  path: string,
  body: unknown,
  onNotice: (msg: string) => void
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await postOnce<T>(path, body);
      onNotice("");
      return result;
    } catch (err) {
      const e = err as ApiError;
      if (e.kind !== "throttled" || attempt >= MAX_THROTTLE_RETRIES) {
        onNotice("");
        throw e;
      }
      const wait = 4 * (attempt + 1);
      for (let s = wait; s > 0; s--) {
        onNotice(
          `Bedrock is throttling requests. Retrying in ${s}s (retry ${attempt + 1} of ${MAX_THROTTLE_RETRIES}).`
        );
        await sleep(1000);
      }
      onNotice("");
    }
  }
}

function normalizeUrl(input: string): { url?: string; error?: string } {
  let raw = input.trim();
  if (!raw) return { error: "Paste a documentation URL first." };
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = "https://" + raw;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { error: "That is not a valid URL. Try something like https://docs.example.com/guide." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { error: "Only http and https URLs work." };
  }
  if (!parsed.hostname.includes(".")) {
    return { error: "That hostname does not look right. Include the full domain, like docs.example.com." };
  }
  return { url: parsed.toString() };
}

const ERROR_TITLES: Record<ErrorKind, string> = {
  url: "That URL was rejected",
  fetch: "Could not fetch the docs",
  throttled: "Bedrock is throttling requests",
  timeout: "A request timed out",
  network: "Network problem",
  other: "Something went wrong",
};

const PHASE_LABELS: Record<Phase, string> = {
  tests: "while writing the test questions",
  before: "while answering without the lesson",
  lesson: "while writing the lesson",
  after: "while answering with the lesson",
  done: "",
};

// ── Small components ──────────────────────────────────────────────────────────

function Pill({ result, pending }: { result?: QResult; pending: "wait" | "active" }) {
  if (result?.pass === true) return <span className={`${styles.pill} ${styles.pillPass}`}>Pass</span>;
  if (result?.pass === false) return <span className={`${styles.pill} ${styles.pillFail}`}>Fail</span>;
  return (
    <span className={`${styles.pill} ${styles.pillWait}`} aria-label={pending === "active" ? "In progress" : "Waiting"}>
      {pending === "active" ? <span className={styles.spin}>⟳</span> : "–"}
    </span>
  );
}

type StepState = "pending" | "active" | "done" | "error";

function Step({ state, label, count }: { state: StepState; label: string; count?: string }) {
  const icon = state === "done" ? "✓" : state === "error" ? "✕" : state === "active" ? "⟳" : "○";
  const cls =
    state === "done" ? styles.stepDone
    : state === "active" ? styles.stepActive
    : state === "error" ? styles.stepError
    : styles.stepPending;
  return (
    <li className={`${styles.step} ${cls}`}>
      <span className={`${styles.stepIcon} ${state === "active" ? styles.spin : ""}`} aria-hidden>
        {icon}
      </span>
      <span>{label}</span>
      {count && <span className={styles.stepCount}>{count}</span>}
    </li>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <button type="button" className={styles.copy} onClick={copy}>
      {copied ? "Copied" : "Copy lesson"}
    </button>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────

const EMPTY: RunData = { url: "", before: {}, after: {} };

export default function Home() {
  const [input, setInput] = useState("");
  const [data, setData] = useState<RunData>(EMPTY);
  const [phase, setPhase] = useState<Phase | null>(null); // null = not started
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<RunError | null>(null);
  const [inputError, setInputError] = useState("");
  const [notice, setNotice] = useState("");
  const [modelKey, setModelKey] = useState<ModelKey>(DEFAULT_MODEL_KEY);

  // The ref is the source of truth so a retry resumes from what already finished.
  const dataRef = useRef<RunData>(EMPTY);
  const phaseRef = useRef<Phase>("tests");

  const patch = useCallback((fn: (d: RunData) => RunData) => {
    dataRef.current = fn(dataRef.current);
    setData(dataRef.current);
  }, []);

  // A finished run kept in this tab (for example while signing in) comes back on load.
  useEffect(() => {
    const pending = readPendingRun();
    if (!pending || dataRef.current.questions) return;
    dataRef.current = pending;
    setData(pending);
    setInput(pending.url);
    phaseRef.current = "done";
    setPhase("done");
    if (pending.agentModel) setModelKey(pending.agentModel);
  }, []);
  const goto = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  const execute = useCallback(async () => {
    setRunning(true);
    setError(null);
    const url = dataRef.current.url;
    const agentModel = dataRef.current.agentModel ?? DEFAULT_MODEL_KEY;
    const track = (u: Usage | undefined) => {
      if (u) patch((d) => ({ ...d, runCost: addUsage(d.runCost, u) }));
    };

    // Answers the hidden half one question at a time, grading each as it finishes.
    const answerHidden = async (which: "before" | "after") => {
      const questions = dataRef.current.questions!.filter((q) => q.half === "hidden");
      const lesson = which === "after" ? dataRef.current.lesson : undefined;
      for (const q of questions) {
        if (dataRef.current[which][q.id]?.pass !== undefined) continue;
        let answer = dataRef.current[which][q.id]?.answer;
        if (answer === undefined) {
          const a = await post<AnswerResponse>(
            "/api/answer",
            { question: q.question, url, startMode: "home", modelKey: agentModel, ...(lesson ? { lesson } : {}) },
            setNotice
          );
          answer = a.answer;
          track(a.usage);
          patch((d) => ({ ...d, [which]: { ...d[which], [q.id]: { answer } } }));
        }
        const g = await post<GradeResponse>(
          "/api/grade",
          { question: q.question, keyFacts: q.keyFacts, answer },
          setNotice
        );
        track(g.usage);
        patch((d) => ({
          ...d,
          [which]: { ...d[which], [q.id]: { answer, pass: g.pass, reason: g.reason } },
        }));
      }
    };

    try {
      if (!dataRef.current.questions) {
        goto("tests");
        const t = await post<TestsResponse>("/api/tests", { url }, setNotice);
        track(t.usage);
        const qs = t.questions;
        if (
          !Array.isArray(qs) ||
          !qs.some((q) => q.half === "hidden") ||
          !qs.some((q) => q.half === "lesson")
        ) {
          throw new ApiError("The test generator returned an unexpected shape.", "other");
        }
        patch((d) => ({ ...d, questions: qs }));
      }

      goto("before");
      await answerHidden("before");

      if (dataRef.current.lesson === undefined) {
        goto("lesson");
        const questions = dataRef.current.questions!;
        const l = await post<LessonResponse>(
          "/api/lesson",
          {
            url,
            questions: questions
              .filter((q) => q.half === "lesson")
              .map((q) => ({ question: q.question, keyFacts: q.keyFacts })),
          },
          setNotice
        );
        track(l.usage);
        const leak = questions
          .filter((q) => q.half === "hidden")
          .map((q) => ({ questionId: q.id, results: leakCheck(l.lesson, q.keyFacts) }));
        patch((d) => ({ ...d, lesson: l.lesson, leak }));
      }

      goto("after");
      await answerHidden("after");
      goto("done");
    } catch (err) {
      const e = err as ApiError;
      setError({
        kind: e.kind ?? "other",
        phase: phaseRef.current,
        message: e.message || "Unknown error",
      });
    } finally {
      setNotice("");
      setRunning(false);
    }
  }, [patch]);

  const handleRun = () => {
    if (running) return;
    const { url, error: bad } = normalizeUrl(input);
    if (!url) {
      setInputError(bad ?? "Invalid URL");
      return;
    }
    setInputError("");
    clearPendingRun();
    dataRef.current = { url, before: {}, after: {}, agentModel: modelKey };
    setData(dataRef.current);
    setPhase("tests");
    void execute();
  };

  const startOver = () => {
    clearPendingRun();
    dataRef.current = EMPTY;
    setData(EMPTY);
    setPhase(null);
    setError(null);
    setInputError("");
  };

  // ── Derived ──
  const hidden = (data.questions ?? []).filter((q) => q.half === "hidden");
  const count = (which: "before" | "after") =>
    hidden.filter((q) => data[which][q.id]?.pass !== undefined).length;
  const passes = (which: "before" | "after") => hidden.filter((q) => data[which][q.id]?.pass).length;
  const done = phase === "done" && !error;
  const started = phase !== null;
  const doneCount = count("before") + count("after");
  const progress =
    hidden.length === 0 ? 0 : ((data.questions ? 1 : 0) + doneCount + (data.lesson !== undefined ? 1 : 0)) /
      (hidden.length * 2 + 2);

  const stepState = (p: Phase): StepState => {
    const order: Phase[] = ["tests", "before", "lesson", "after", "done"];
    const cur = phase ? order.indexOf(phase) : -1;
    const mine = order.indexOf(p);
    if (error && phase === p) return "error";
    if (mine < cur || phase === "done") return "done";
    if (mine === cur) return running ? "active" : "pending";
    return "pending";
  };

  // A hidden question "overlaps" when the lesson repeats one of its key facts. The lesson writer
  // never saw the hidden questions, so this is coincidence with the docs, not a leak.
  const overlapFor = (id: string) =>
    (data.leak?.find((l) => l.questionId === id)?.results ?? []).filter((r) => r.leaked);
  const overlaps = (id: string) => overlapFor(id).length > 0;
  const clean = hidden.filter((q) => !overlaps(q.id));
  const overlapCount = hidden.length - clean.length;
  const cleanPasses = (which: "before" | "after") => clean.filter((q) => data[which][q.id]?.pass).length;
  const review = (data.leak ?? []).flatMap((l) => l.results).filter((r) => !r.leaked && r.review);

  const activeIndex = (which: "before" | "after") => hidden.findIndex((q) => data[which][q.id]?.pass === undefined);

  return (
    <main className={styles.page}>
      <AuthBar />
      <h1 className={styles.title}>First Contact</h1>
      <p className={styles.subtitle}>
        Paste a docs URL. An agent answers six hidden test questions cold, reads a lesson written from the
        other six, then answers the same six again. The score change shows what the lesson is worth.
      </p>

      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          handleRun();
        }}
      >
        <input
          className={styles.input}
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-label="Documentation URL"
          aria-invalid={inputError ? true : undefined}
          placeholder="https://docs.example.com/guide"
          value={input}
          disabled={running}
          onChange={(e) => {
            setInput(e.target.value);
            setInputError("");
          }}
        />
        <button className={styles.button} type="submit" disabled={running || !input.trim()}>
          {running ? "Running…" : done || error ? "Run again" : "Run"}
        </button>
      </form>
      <fieldset className={styles.models} disabled={running}>
        <legend className={styles.modelsLegend}>Agent model</legend>
        {Object.values(CURATED_MODELS).map((m) => (
          <label key={m.key} className={styles.modelOption}>
            <input
              type="radio"
              name="agentModel"
              value={m.key}
              checked={modelKey === m.key}
              onChange={() => setModelKey(m.key)}
            />
            <span className={styles.modelName}>{m.label}</span>
            <span className={styles.modelRate}>{formatRates(m)}</span>
          </label>
        ))}
        <p className={styles.modelsNote}>
          Curated AWS Bedrock models for the live demo. Commercial release adds full model catalog, workspace quotas,
          and team plans.
        </p>
      </fieldset>
      {inputError && (
        <p className={styles.hint} role="alert" style={{ color: "var(--fail)" }}>
          {inputError}
        </p>
      )}

      {error && (
        <div className={styles.error} role="alert">
          <div className={styles.errorTitle}>{ERROR_TITLES[error.kind]}</div>
          <div className={styles.errorBody}>
            {error.message} <span style={{ opacity: 0.7 }}>(Stopped {PHASE_LABELS[error.phase]}.)</span>
          </div>
          <div className={styles.errorActions}>
            {error.kind !== "url" && (
              <button type="button" className={styles.button} onClick={() => void execute()}>
                Retry
              </button>
            )}
            <button type="button" className={styles.linkButton} onClick={startOver}>
              Start over
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div className={styles.notice} role="status">
          {notice}
        </div>
      )}

      {started && (
        <section className={styles.card} aria-label="Progress">
          <div className={styles.cardTitle}>Progress</div>
          <ol className={styles.steps}>
            <Step state={stepState("tests")} label="Writing 12 test questions" />
            <Step
              state={stepState("before")}
              label="Answering the hidden questions, no lesson"
              count={hidden.length ? `${count("before")}/${hidden.length}` : undefined}
            />
            <Step state={stepState("lesson")} label="Writing the lesson" />
            <Step
              state={stepState("after")}
              label="Answering the hidden questions, with the lesson"
              count={hidden.length ? `${count("after")}/${hidden.length}` : undefined}
            />
          </ol>
          <div
            className={styles.bar}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
          >
            <div className={styles.barFill} style={{ width: `${Math.max(done ? 1 : progress, 0.03) * 100}%` }} />
          </div>
        </section>
      )}

      {done && hidden.length > 0 && (
        <section className={`${styles.card} ${styles.score}`} aria-label="Score">
          <div className={styles.scoreLabel}>Clean score (hidden questions with no overlap)</div>
          {clean.length > 0 ? (
            <>
              <div className={styles.scoreRow}>
                <span className={`${styles.scoreNum} ${styles.scoreBefore}`}>
                  {cleanPasses("before")}/{clean.length}
                </span>
                <span className={styles.scoreArrow} aria-label="to">
                  →
                </span>
                <span className={`${styles.scoreNum} ${styles.scoreAfter}`}>
                  {cleanPasses("after")}/{clean.length}
                </span>
              </div>
              <div className={styles.scoreNote}>before the lesson → after the lesson</div>
            </>
          ) : (
            <div className={styles.scoreNote}>Every hidden question overlaps with the lesson, so there is no clean score.</div>
          )}
          <div className={styles.fullScore}>
            All {hidden.length} hidden questions: {passes("before")}/{hidden.length} → {passes("after")}/{hidden.length}
            {overlapCount > 0 ? ` (${overlapCount} overlap)` : ""}
          </div>
        </section>
      )}
      {done && hidden.length > 0 && <RunCostCard agentModel={data.agentModel} runCost={data.runCost} />}
      {done && hidden.length > 0 && <SaveRun data={data} />}
      {hidden.length > 0 && (
        <section className={styles.card} aria-label="Questions">
          <div className={styles.cardTitle}>Hidden questions</div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Question</th>
                  <th className={styles.colResult}>Before</th>
                  <th className={styles.colResult}>After</th>
                </tr>
              </thead>
              <tbody>
                {hidden.map((q, i) => (
                  <tr key={q.id}>
                    <td>
                      <span className={styles.qType}>
                        {q.type}
                        {overlaps(q.id) && <span className={styles.overlapTag}>Overlap</span>}
                      </span>
                      {q.question}
                      {overlapFor(q.id).map((r) => (
                        <span key={r.fact} className={styles.matchNote}>
                          Fact: {r.fact}
                          <br />
                          Lesson line: {r.lessonLine ?? "(no single line matches)"}
                        </span>
                      ))}
                    </td>
                    <td className={styles.colResult} title={data.before[q.id]?.reason}>
                      <Pill
                        result={data.before[q.id]}
                        pending={running && phase === "before" && activeIndex("before") === i ? "active" : "wait"}
                      />
                    </td>
                    <td className={styles.colResult} title={data.after[q.id]?.reason}>
                      <Pill
                        result={data.after[q.id]}
                        pending={running && phase === "after" && activeIndex("after") === i ? "active" : "wait"}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {data.lesson !== undefined && (
        <section className={styles.card} aria-label="Lesson">
          <div className={styles.cardHead}>
            <div className={styles.cardTitle}>Lesson ({data.lesson.length} characters)</div>
            <CopyButton text={data.lesson} />
          </div>
          <pre className={styles.lesson}>{data.lesson}</pre>
        </section>
      )}

      {data.leak && (
        <section className={styles.card} aria-label="Overlap check">
          <div className={styles.cardHead}>
            <div className={styles.cardTitle}>Overlap check</div>
            <span
              className={styles.leakBadge}
              style={{
                color: overlapCount ? "var(--warn)" : "var(--pass)",
                background: overlapCount ? "var(--warn-bg)" : "var(--pass-bg)",
              }}
            >
              {overlapCount === 0
                ? "No overlap"
                : `${overlapCount} ${overlapCount === 1 ? "question overlaps" : "questions overlap"} with the lesson`}
            </span>
          </div>
          <p className={styles.leakText}>
            The lesson writer never saw the hidden questions, so overlap is the docs and the lesson covering the
            same facts, not a leak.
            {review.length > 0 &&
              ` ${review.length} other ${review.length === 1 ? "fact shares" : "facts share"} many words with the lesson (not counted as overlap).`}
          </p>
        </section>
      )}
    </main>
  );
}
