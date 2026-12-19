"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CURATED_MODELS, DEFAULT_MODEL_KEY, formatRates, type ModelKey } from "@/lib/cost.mjs";
import {
  BYOK_HEADERS,
  BYOK_MODEL_PRESETS,
  BYOK_PROVIDERS,
  BYOK_PROVIDER_LABELS,
  parseModelId,
  type ByokProvider,
} from "@/lib/byok.mjs";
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
import { useSession } from "@/lib/use-session";
import { exportReportFromRun } from "@/lib/export-report";
import Link from "next/link";
import { SAMPLE_REPORTS } from "@/lib/sample-reports";
import AuthBar from "./components/AuthBar";
import ExportBar from "./components/ExportBar";
import RunCostCard from "./components/RunCostCard";
import SaveRun from "./components/SaveRun";
import styles from "./page.module.css";

// ── Types ─────────────────────────────────────────────────────────────────────

type Phase = "tests" | "before" | "lesson" | "after" | "done";
type ErrorKind = "url" | "fetch" | "throttled" | "timeout" | "network" | "auth" | "quota" | "other";
type Mode = "hosted" | "byok";
const CUSTOM_MODEL = "__custom__";

interface QuotaInfo {
  limit: number;
  used: number;
  remaining: number;
  isSignedIn: boolean;
  resetsAt: string;
}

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

async function postOnce<T>(path: string, body: unknown, extraHeaders: Record<string, string>): Promise<T> {
  let resp: Response;
  try {
    resp = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...extraHeaders },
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
  let data: { error?: string; code?: string } | null = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Non-JSON body, for example a gateway timeout page.
  }
  if (resp.ok && data) return data as T;

  const message = data?.error ?? `HTTP ${resp.status}`;
  if (resp.status === 401 && extraHeaders[BYOK_HEADERS.apiKey]) {
    throw new ApiError(message, "auth", resp.status);
  }
  // The daily hosted limit is final for today: no backoff and retry.
  if (resp.status === 429 && data?.code === "quota_exceeded") {
    throw new ApiError(message, "quota", resp.status);
  }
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

/** Posts one request. Backs off and retries a few times when the model provider throttles. */
async function post<T>(
  path: string,
  body: unknown,
  onNotice: (msg: string) => void,
  extraHeaders: Record<string, string> = {}
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await postOnce<T>(path, body, extraHeaders);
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
          `${extraHeaders[BYOK_HEADERS.apiKey] ? "Your model provider is" : "Bedrock is"} throttling requests. Retrying in ${s}s (retry ${attempt + 1} of ${MAX_THROTTLE_RETRIES}).`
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
  throttled: "The model provider is throttling requests",
  auth: "Your API key was rejected",
  quota: "Daily hosted limit reached",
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
  // Bring your own key. The key lives only in this component's memory: no storage, cookie or URL.
  const [mode, setMode] = useState<Mode>("hosted");
  const [provider, setProvider] = useState<ByokProvider>("anthropic");
  const [preset, setPreset] = useState<string>(BYOK_MODEL_PRESETS.anthropic[0]);
  const [customModel, setCustomModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const apiKeyRef = useRef("");
  const session = useSession();
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  // Set when all hidden questions passed cold and the lesson steps were skipped to save tokens.
  const [coldSkipped, setColdSkipped] = useState(false);
  const [switchNote, setSwitchNote] = useState("");
  const forceLessonRef = useRef(false);
  useEffect(() => {
    apiKeyRef.current = apiKey;
  }, [apiKey]);

  const refreshQuota = useCallback(async () => {
    try {
      const resp = await fetch("/api/quota", { cache: "no-store" });
      if (!resp.ok) return;
      setQuota((await resp.json()) as QuotaInfo);
    } catch {
      // The status line is optional. Leave the last known value.
    }
  }, []);
  // On load, and again whenever sign-in state changes, since the limit differs.
  useEffect(() => {
    if (session.status === "loading") return;
    void refreshQuota();
  }, [session.status, refreshQuota]);

  // The ref is the source of truth so a retry resumes from what already finished.
  const dataRef = useRef<RunData>(EMPTY);
  const phaseRef = useRef<Phase>("tests");

  const patch = useCallback((fn: (d: RunData) => RunData) => {
    dataRef.current = fn(dataRef.current);
    setData(dataRef.current);
  }, []);

  // /?url=https://... prefills the URL input once on load. Anything that is not http(s) is ignored.
  useEffect(() => {
    const u = new URLSearchParams(window.location.search).get("url")?.trim();
    if (u && /^https?:\/\//i.test(u)) setInput((cur) => cur || u);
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
    // BYOK runs send provider, model and key as headers on every call. The key comes from memory only.
    const byokInfo = dataRef.current.byok;
    const callHeaders = (): Record<string, string> => {
      if (!byokInfo) return {};
      if (!apiKeyRef.current.trim()) throw new ApiError("Enter your API key to continue.", "auth");
      return {
        [BYOK_HEADERS.provider]: byokInfo.provider,
        [BYOK_HEADERS.model]: byokInfo.modelId,
        [BYOK_HEADERS.apiKey]: apiKeyRef.current.trim(),
      };
    };
    const call = <T,>(path: string, body: unknown) => post<T>(path, body, setNotice, callHeaders());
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
          const a = await call<AnswerResponse>("/api/answer", {
            question: q.question,
            url,
            startMode: "home",
            ...(byokInfo ? {} : { modelKey: agentModel }),
            ...(lesson ? { lesson } : {}),
          });
          answer = a.answer;
          track(a.usage);
          patch((d) => ({ ...d, [which]: { ...d[which], [q.id]: { answer } } }));
        }
        const g = await call<GradeResponse>("/api/grade", { question: q.question, keyFacts: q.keyFacts, answer });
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
        const t = await call<TestsResponse>("/api/tests", { url });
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

      // 6/6 cold: the lesson cannot add anything, so skip it and its 6 questions (about half the tokens).
      // "Generate lesson anyway" sets forceLessonRef to run them on demand.
      const hiddenNow = dataRef.current.questions!.filter((q) => q.half === "hidden");
      if (
        !forceLessonRef.current &&
        dataRef.current.lesson === undefined &&
        hiddenNow.length > 0 &&
        hiddenNow.every((q) => dataRef.current.before[q.id]?.pass === true)
      ) {
        setColdSkipped(true);
        goto("done");
        return;
      }
      setColdSkipped(false);

      if (dataRef.current.lesson === undefined) {
        goto("lesson");
        const questions = dataRef.current.questions!;
        const l = await call<LessonResponse>("/api/lesson", {
          url,
          questions: questions
            .filter((q) => q.half === "lesson")
            .map((q) => ({ question: q.question, keyFacts: q.keyFacts })),
        });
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
      if (!byokInfo) void refreshQuota();
    }
  }, [patch, refreshQuota]);

  const handleRun = () => {
    if (running) return;
    const { url, error: bad } = normalizeUrl(input);
    if (!url) {
      setInputError(bad ?? "Invalid URL");
      return;
    }
    let byok: RunData["byok"];
    if (mode === "byok") {
      const modelId = parseModelId(preset === CUSTOM_MODEL ? customModel : preset);
      if (!modelId) {
        setInputError("Enter a valid model ID (letters, digits and . _ : / - only, up to 100 characters).");
        return;
      }
      if (!apiKey.trim()) {
        setInputError(`Enter your ${BYOK_PROVIDER_LABELS[provider]} API key.`);
        return;
      }
      byok = { provider, modelId };
    }
    setInputError("");
    clearPendingRun();
    forceLessonRef.current = false;
    setColdSkipped(false);
    setSwitchNote("");
    dataRef.current = byok ? { url, before: {}, after: {}, byok } : { url, before: {}, after: {}, agentModel: modelKey };
    setData(dataRef.current);
    setPhase("tests");
    void execute();
  };

  const startOver = () => {
    clearPendingRun();
    forceLessonRef.current = false;
    setColdSkipped(false);
    setSwitchNote("");
    dataRef.current = EMPTY;
    setData(EMPTY);
    setPhase(null);
    setError(null);
    setInputError("");
  };

  const generateLessonAnyway = () => {
    if (running) return;
    forceLessonRef.current = true;
    setColdSkipped(false);
    setSwitchNote("");
    void execute();
  };

  const testWithNovaLite = () => {
    if (running) return;
    setMode("hosted");
    setModelKey("nova-lite");
    setSwitchNote("Switched to Hosted Amazon Nova Lite. Press Run to test the same URL.");
  };

  const switchToByok = () => {
    startOver();
    setMode("byok");
  };

  // ── Derived ──
  const skippedModel = data.byok ? data.byok.modelId : CURATED_MODELS[data.agentModel ?? DEFAULT_MODEL_KEY].label;
  const alreadyNovaLite = !data.byok && (data.agentModel ?? DEFAULT_MODEL_KEY) === "nova-lite";
  const hidden = (data.questions ?? []).filter((q) => q.half === "hidden");
  const count = (which: "before" | "after") =>
    hidden.filter((q) => data[which][q.id]?.pass !== undefined).length;
  const passes = (which: "before" | "after") => hidden.filter((q) => data[which][q.id]?.pass).length;
  const done = phase === "done" && !error && !coldSkipped;
  const started = phase !== null;
  const doneCount = count("before") + count("after");
  const progress = coldSkipped ? 1 :
    hidden.length === 0 ? 0 : ((data.questions ? 1 : 0) + doneCount + (data.lesson !== undefined ? 1 : 0)) /
      (hidden.length * 2 + 2);

  const stepState = (p: Phase): StepState => {
    if (coldSkipped && (p === "lesson" || p === "after")) return "pending";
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
      {(session.status === "out" || session.status === "unavailable") && (
        <p className={styles.signInNote}>
          No sign-in needed to run single-URL tests or use your own API key. Sign in to save reports and track history.
        </p>
      )}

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
      <div className={styles.modeTabs} role="group" aria-label="Model source">
        {(["hosted", "byok"] as const).map((m) => (
          <button
            key={m}
            type="button"
            className={`${styles.modeTab} ${mode === m ? styles.modeTabActive : ""}`}
            aria-pressed={mode === m}
            disabled={running}
            onClick={() => setMode(m)}
          >
            {m === "hosted" ? "Hosted (AWS Bedrock)" : "Bring your own key"}
          </button>
        ))}
      </div>
      {mode === "hosted" ? (
        <fieldset className={styles.models} disabled={running} id="panel-hosted" aria-label="Hosted agent model">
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
          {quota && (
            <p className={styles.quotaLine} role="status">
              {quota.isSignedIn
                ? `${quota.remaining} of ${quota.limit} hosted runs left today · Unlimited with BYOK`
                : `${quota.remaining} of ${quota.limit} free hosted runs left today · Sign in for 10/day · Unlimited with BYOK`}
            </p>
          )}
        </fieldset>
      ) : (
        <fieldset className={styles.models} disabled={running} aria-label="Bring your own key">
          <legend className={styles.modelsLegend}>Your provider and model</legend>
          <div className={styles.byokRow}>
            <label className={styles.byokField}>
              <span className={styles.byokLabel}>Provider</span>
              <select
                className={styles.select}
                value={provider}
                onChange={(e) => {
                  const next = e.target.value as ByokProvider;
                  setProvider(next);
                  setPreset(BYOK_MODEL_PRESETS[next][0]);
                  setCustomModel("");
                }}
              >
                {BYOK_PROVIDERS.map((p) => (
                  <option key={p} value={p}>
                    {BYOK_PROVIDER_LABELS[p]}
                  </option>
                ))}
              </select>
            </label>
            <label className={styles.byokField}>
              <span className={styles.byokLabel}>Model</span>
              <select className={styles.select} value={preset} onChange={(e) => setPreset(e.target.value)}>
                {BYOK_MODEL_PRESETS[provider].map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
                <option value={CUSTOM_MODEL}>Custom model ID…</option>
              </select>
            </label>
          </div>
          {preset === CUSTOM_MODEL && (
            <input
              className={`${styles.input} ${styles.byokInput}`}
              type="text"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              aria-label="Custom model ID"
              placeholder="Model ID, for example gpt-4o-mini"
              value={customModel}
              onChange={(e) => setCustomModel(e.target.value)}
            />
          )}
          <div className={styles.byokKeyRow}>
            <input
              className={`${styles.input} ${styles.byokInput}`}
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={`${BYOK_PROVIDER_LABELS[provider]} API key`}
              placeholder={`${BYOK_PROVIDER_LABELS[provider]} API key`}
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
            />
            <button type="button" className={styles.linkButton} onClick={() => setApiKey("")} disabled={!apiKey}>
              Clear
            </button>
          </div>
          <p className={styles.modelsNote}>
            Key stays in browser memory only. Used only for this run and never saved or logged.
          </p>
        </fieldset>
      )}
      {inputError && (
        <p className={styles.hint} role="alert" style={{ color: "var(--fail)" }}>
          {inputError}
        </p>
      )}

      {!started && !running && (
        <section className={styles.samples} aria-label="Sample reports">
          <h2 className={styles.samplesTitle}>Or explore an instant sample report</h2>
          <div className={styles.sampleGrid}>
            {SAMPLE_REPORTS.map((s) => (
              <Link key={s.slug} href={`/samples/${s.slug}`} className={styles.sampleCard}>
                <span className={styles.sampleCardTitle}>{s.title}</span>
                <span className={styles.sampleCardDomain}>{s.domain}</span>
                <span className={styles.sampleScore} aria-label={`Clean score ${s.score.before} of ${s.score.total} before, ${s.score.after} of ${s.score.total} after`}>
                  {s.score.before}/{s.score.total} → {s.score.after}/{s.score.total}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {error && (
        <div className={styles.error} role="alert">
          <div className={styles.errorTitle}>{ERROR_TITLES[error.kind]}</div>
          <div className={styles.errorBody}>
            {error.message}
            {error.kind !== "quota" && <span style={{ opacity: 0.7 }}> (Stopped {PHASE_LABELS[error.phase]}.)</span>}
          </div>
          <div className={styles.errorActions}>
            {error.kind === "quota" && (
              <button type="button" className={styles.button} onClick={switchToByok}>
                Switch to Bring your own key
              </button>
            )}
            {error.kind !== "url" && error.kind !== "quota" && (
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

      {coldSkipped && !running && !error && (
        <div className={styles.skipBanner} role="status">
          <div>
            6/6 cold — your docs already work out of the box for {skippedModel}. Skipped lesson generation to save
            tokens.
          </div>
          <div className={styles.skipActions}>
            <button type="button" className={styles.linkButton} onClick={generateLessonAnyway}>
              Generate lesson anyway
            </button>
            {!alreadyNovaLite && (
              <button type="button" className={styles.linkButton} onClick={testWithNovaLite}>
                Test with Amazon Nova Lite
              </button>
            )}
          </div>
          {switchNote && <div className={styles.skipNote}>{switchNote}</div>}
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
            <Step state={stepState("lesson")} label="Writing the lesson" count={coldSkipped ? "skipped" : undefined} />
            <Step
              state={stepState("after")}
              label="Answering the hidden questions, with the lesson"
              count={coldSkipped ? "skipped" : hidden.length ? `${count("after")}/${hidden.length}` : undefined}
            />
          </ol>
          <div
            className={styles.bar}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
          >
            <div className={styles.barFill} style={{ width: `${Math.max(done || coldSkipped ? 1 : progress, 0.03) * 100}%` }} />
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
      {(done || (coldSkipped && !running)) && hidden.length > 0 && <RunCostCard agentModel={data.agentModel} byok={data.byok} runCost={data.runCost} />}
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
                  {!coldSkipped && <th className={styles.colResult}>After</th>}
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
                    {!coldSkipped && (
                      <td className={styles.colResult} title={data.after[q.id]?.reason}>
                      <Pill
                        result={data.after[q.id]}
                        pending={running && phase === "after" && activeIndex("after") === i ? "active" : "wait"}
                      />
                    </td>
                    )}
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
          {done && exportReportFromRun(data) && <ExportBar report={exportReportFromRun(data)!} />}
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
