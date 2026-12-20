"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CURATED_MODELS, DEFAULT_MODEL_KEY, type ModelKey } from "@/lib/cost.mjs";
import {
  BYOK_HEADERS,
  BYOK_MODEL_PRESETS,
  BYOK_PROVIDERS,
  BYOK_PROVIDER_LABELS,
  parseModelId,
  type ByokInfo,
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
import { ApiError, post, type ErrorKind } from "@/lib/client-api";
import { addUsage, clearPendingRun, readPendingRun, type RunData } from "@/lib/saved-run";
import { useSession } from "@/lib/use-session";
import { exportReportFromRun } from "@/lib/export-report";
import Link from "next/link";
import { SAMPLE_REPORTS } from "@/lib/sample-reports";
import ExportBar from "./components/ExportBar";
import { DeltaBadge, describeModelCost, KpiGrid, LessonStudio, QuestionAudit, type AuditRow } from "./components/report-parts";
import SaveRun from "./components/SaveRun";
import SuiteRunner from "./components/SuiteRunner";
import styles from "./page.module.css";

// ── Types ─────────────────────────────────────────────────────────────────────

type Phase = "tests" | "before" | "lesson" | "after" | "done";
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

/** Compact price line, for example "$1.10 / $5.50 per 1M". */
const formatRatesCompact = (m: { inputPerMillion: number; outputPerMillion: number }) =>
  `$${m.inputPerMillion.toFixed(2)} / $${m.outputPerMillion.toFixed(2)} per 1M`;

type StepState = "pending" | "active" | "done" | "error";

function StepIcon({ state }: { state: StepState }) {
  const common = { width: 16, height: 16, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;
  if (state === "done")
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="6.2" />
        <path d="M5.2 8.2l2 2 3.6-4" />
      </svg>
    );
  if (state === "error")
    return (
      <svg {...common}>
        <circle cx="8" cy="8" r="6.2" />
        <path d="M5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4" />
      </svg>
    );
  if (state === "active")
    return (
      <svg {...common} className={styles.spin}>
        <path d="M8 1.8a6.2 6.2 0 1 0 6.2 6.2" />
      </svg>
    );
  return (
    <svg {...common}>
      <circle cx="8" cy="8" r="6.2" strokeDasharray="2 2.4" />
    </svg>
  );
}

function Step({ state, label, count }: { state: StepState; label: string; count?: string }) {
  const cls =
    state === "done" ? styles.stepDone
    : state === "active" ? styles.stepActive
    : state === "error" ? styles.stepError
    : styles.stepPending;
  return (
    <li className={`${styles.step} ${cls}`}>
      <span className={styles.stepIcon}>
        <StepIcon state={state} />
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
      {copied ? "Copied" : "Copy SKILL.md"}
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
  // Single URL (default) or Docs Suite (2 to 5 URLs, signed in).
  const [inputMode, setInputMode] = useState<"single" | "suite">("single");
  const [suiteRunning, setSuiteRunning] = useState(false);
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

  const busy = running || suiteRunning;
  const resolveSuiteByok = (): { byok: ByokInfo | null; error?: string } => {
    if (mode !== "byok") return { byok: null };
    const modelId = parseModelId(preset === CUSTOM_MODEL ? customModel : preset);
    if (!modelId) {
      return { byok: null, error: "Enter a valid model ID (letters, digits and . _ : / - only, up to 100 characters)." };
    }
    if (!apiKey.trim()) return { byok: null, error: `Enter your ${BYOK_PROVIDER_LABELS[provider]} API key.` };
    return { byok: { provider, modelId } };
  };

  const picker = (
    <div className={styles.modelSection}>
      <div className={styles.modelSectionHead}>
        <span className={styles.sectionLabel}>Model &amp; key</span>
        <div className={styles.segmented} role="group" aria-label="Model source">
          {(["hosted", "byok"] as const).map((m) => (
            <button
              key={m}
              type="button"
              className={`${styles.segment} ${mode === m ? styles.segmentActive : ""}`}
              aria-pressed={mode === m}
              disabled={busy}
              onClick={() => setMode(m)}
            >
              {m === "hosted" ? "Hosted (AWS Bedrock)" : "Bring your own key"}
            </button>
          ))}
        </div>
      </div>
      {mode === "hosted" ? (
        <fieldset className={styles.models} disabled={busy} id="panel-hosted" aria-label="Hosted agent model">
          <legend className={styles.srOnly}>Agent model</legend>
          <div className={styles.modelGrid}>
            {Object.values(CURATED_MODELS).map((m) => (
              <label key={m.key} className={styles.modelOption}>
                <input
                  className={styles.srOnly}
                  type="radio"
                  name="agentModel"
                  value={m.key}
                  checked={modelKey === m.key}
                  onChange={() => setModelKey(m.key)}
                />
                <span className={styles.modelName}>{m.label}</span>
                <span className={styles.modelRate}>{formatRatesCompact(m)}</span>
              </label>
            ))}
          </div>
          <p className={styles.modelsNote}>Curated AWS Bedrock models. Prices are USD per 1M input / output tokens.</p>
        </fieldset>
      ) : (
        <fieldset className={styles.models} disabled={busy} aria-label="Bring your own key">
          <legend className={styles.srOnly}>Your provider and model</legend>
          <div className={styles.byokGrid}>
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
            {preset === CUSTOM_MODEL && (
              <label className={`${styles.byokField} ${styles.byokWide}`}>
                <span className={styles.byokLabel}>Custom model ID</span>
                <input
                  className={`${styles.input} ${styles.mono}`}
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Model ID, for example gpt-4o-mini"
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                />
              </label>
            )}
            <label className={`${styles.byokField} ${styles.byokWide}`}>
              <span className={styles.byokLabel}>{BYOK_PROVIDER_LABELS[provider]} API key</span>
              <span className={styles.byokKeyRow}>
                <input
                  className={`${styles.input} ${styles.mono}`}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={`${BYOK_PROVIDER_LABELS[provider]} API key`}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                />
                <button type="button" className={styles.linkButton} onClick={() => setApiKey("")} disabled={!apiKey}>
                  Clear
                </button>
              </span>
            </label>
          </div>
          <p className={styles.modelsNote}>
            Key stays in browser memory only. Used only for this run and never saved or logged.
          </p>
        </fieldset>
      )}
    </div>
  );

  const quotaText = quota
    ? mode === "byok"
      ? "Unlimited with your own key"
      : quota.isSignedIn
        ? `${quota.remaining} of ${quota.limit} hosted runs left today`
        : `${quota.remaining} of ${quota.limit} free hosted runs left today`
    : null;
  const quotaLow = !!quota && mode === "hosted" && quota.remaining === 0;

  const auditRows: AuditRow[] = hidden.map((q, i) => ({
    id: q.id,
    type: q.type,
    question: q.question,
    overlaps: overlapFor(q.id).map((r) => ({ fact: r.fact, lessonLine: r.lessonLine })),
    before: data.before[q.id],
    after: data.after[q.id],
    beforePending: running && phase === "before" && activeIndex("before") === i ? "active" : "wait",
    afterPending: running && phase === "after" && activeIndex("after") === i ? "active" : "wait",
  }));
  const exportReport = done ? exportReportFromRun(data) : null;
  const mc = describeModelCost(data.agentModel, data.byok, data.runCost);

  return (
    <main className={styles.page}>
      <section className={styles.hero} aria-label="Overview">
        <h1 className={styles.heroTitle}>Measure how well AI agents read your docs.</h1>
        <p className={styles.heroSub}>
          Paste a docs URL. An agent answers hidden questions cold, reads a lesson written from the rest, then answers
          again, and the score change shows what the lesson is worth.
        </p>
        <ol className={styles.method} aria-label="Method">
          <li className={styles.methodItem}>
            <span className={styles.methodNum}>01</span>
            <span className={styles.methodTitle}>Cold test</span>
            <span className={styles.methodText}>An agent answers six hidden questions using only your docs.</span>
          </li>
          <li className={styles.methodItem}>
            <span className={styles.methodNum}>02</span>
            <span className={styles.methodTitle}>Generate SKILL.md</span>
            <span className={styles.methodText}>A compact lesson is written from six other questions.</span>
          </li>
          <li className={styles.methodItem}>
            <span className={styles.methodNum}>03</span>
            <span className={styles.methodTitle}>Verify score lift</span>
            <span className={styles.methodText}>The same six are answered again, with the lesson.</span>
          </li>
        </ol>
      </section>

      <section className={styles.console} aria-label="Benchmark console">
        <div className={styles.consoleHead}>
          <div className={styles.segmented} role="group" aria-label="Test type">
            {(["single", "suite"] as const).map((m) => (
              <button
                key={m}
                type="button"
                className={`${styles.segment} ${inputMode === m ? styles.segmentActive : ""}`}
                aria-pressed={inputMode === m}
                disabled={busy}
                onClick={() => setInputMode(m)}
              >
                {m === "single" ? "Single URL" : "Docs Suite (2–5 URLs)"}
              </button>
            ))}
          </div>
          {quotaText && (
            <span
              className={`${styles.quotaPill} ${quotaLow ? styles.quotaLow : ""}`}
              role="status"
              title={quota && !quota.isSignedIn ? "Sign in for 10 hosted runs a day. Bring your own key for unlimited runs." : undefined}
            >
              <span className={styles.quotaDot} aria-hidden />
              {quotaText}
            </span>
          )}
        </div>
        <div className={styles.consoleBody}>
          {inputMode === "single" ? (
            <>
              <form
                className={styles.inputRow}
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
                  {running ? "Running…" : done || error ? "Run again" : "Run benchmark"}
                </button>
              </form>
              {picker}
            </>
          ) : (
            <SuiteRunner
              agentModel={modelKey}
              resolveByok={resolveSuiteByok}
              apiKey={apiKey}
              onRunningChange={setSuiteRunning}
              onRunFinished={() => void refreshQuota()}
            >
              {picker}
            </SuiteRunner>
          )}
          {inputError && (
            <p className={styles.formErrorLine} role="alert">
              {inputError}
            </p>
          )}
          {(session.status === "out" || session.status === "unavailable") && (
            <p className={styles.signInNote}>
              No sign-in needed for single-URL tests or your own API key. Sign in to save reports and track history.
            </p>
          )}
        </div>
      </section>

      {!started && !busy && (
        <section id="samples" className={styles.samples} aria-label="Sample reports">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>Verified benchmark reports</h2>
            <span className={styles.sectionNote}>Real Claude Haiku 4.5 runs · No sign-in required</span>
          </div>
          <div className={styles.sampleGrid}>
            {SAMPLE_REPORTS.map((s) => (
              <Link key={s.slug} href={`/samples/${s.slug}`} className={styles.sampleCard}>
                <span className={styles.sampleCardTitle}>{s.title}</span>
                <span className={styles.sampleCardDomain}>{s.domain}</span>
                <span
                  className={styles.sampleScoreRow}
                  aria-label={`Clean score ${s.score.before} of ${s.score.total} before, ${s.score.after} of ${s.score.total} after`}
                >
                  <span className={styles.sampleScore}>
                    <span className={styles.sampleBefore}>
                      {s.score.before}/{s.score.total}
                    </span>
                    <span className={styles.kpiArrow}>→</span>
                    <span className={styles.sampleAfter}>
                      {s.score.after}/{s.score.total}
                    </span>
                  </span>
                  <DeltaBadge before={s.score.before} after={s.score.after} />
                </span>
                <span className={styles.sampleFoot}>Inspect report →</span>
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
            6/6 cold. Your docs already work out of the box for {skippedModel}. Skipped lesson generation to save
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
        <section className={styles.section} aria-label="Progress">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>Progress</h2>
          </div>
          <div className={`${styles.panel} ${styles.panelPad}`}>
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
          </div>
        </section>
      )}

      {done && hidden.length > 0 && (
        <KpiGrid
          clean={{ before: cleanPasses("before"), after: cleanPasses("after"), total: clean.length }}
          all={{ before: passes("before"), after: passes("after"), total: hidden.length }}
          overlapCount={overlapCount}
          {...mc}
        />
      )}
      {coldSkipped && !running && !error && hidden.length > 0 && data.runCost && (
        <p className={styles.coldCost}>
          Run cost {mc.cost}
          {mc.costSub ? ` · ${mc.costSub}` : ""}
        </p>
      )}
      {done && hidden.length > 0 && <SaveRun data={data} />}
      {hidden.length > 0 && <QuestionAudit rows={auditRows} showAfter={!coldSkipped} />}

      {data.lesson !== undefined && (
        <LessonStudio
          text={data.lesson}
          actions={exportReport ? <ExportBar report={exportReport} /> : <CopyButton text={data.lesson} />}
        />
      )}

      {data.leak && (
        <section className={styles.section} aria-label="Overlap check">
          <div className={styles.sectionHead}>
            <h2 className={styles.sectionTitle}>Overlap check</h2>
          </div>
          <div className={`${styles.panel} ${styles.panelPad}`}>
            <p className={styles.leakText}>
              The lesson writer never saw the hidden questions, so overlap is the docs and the lesson covering the
              same facts, not a leak.
              {overlapCount > 0 &&
                ` ${overlapCount} ${overlapCount === 1 ? "question overlaps" : "questions overlap"} with the lesson.`}
              {review.length > 0 &&
                ` ${review.length} other ${review.length === 1 ? "fact shares" : "facts share"} many words with the lesson (not counted as overlap).`}
            </p>
          </div>
        </section>
      )}
    </main>
  );
}
