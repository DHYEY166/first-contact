"use client";

import { useState, useCallback } from "react";
import type {
  Question,
  AnswerResult,
  GradeResult,
  TestsResponse,
  AnswerResponse,
  GradeResponse,
} from "@/types";

// ── Types ─────────────────────────────────────────────────────────────────────

type RunStatus = "idle" | "generating" | "running" | "done" | "error";

type QuestionStatus = "pending" | "answering" | "grading" | "done" | "error";

interface QuestionState {
  question: Question;
  status: QuestionStatus;
  answer?: AnswerResult;
  grade?: GradeResult;
  errorMsg?: string;
}

// ── API helpers ───────────────────────────────────────────────────────────────

// Request bodies go out as {"payload": base64(JSON)}: the CDN firewall rejects some
// plain strings (e.g. ".aws/credentials") that can appear in answers. Responses are plain JSON.
function toBase64(text: string): string {
  let binary = "";
  new TextEncoder().encode(text).forEach((b) => (binary += String.fromCharCode(b)));
  return btoa(binary);
}

async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const resp = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ payload: toBase64(JSON.stringify(body)) }),
  });
  const text = await resp.text();
  let data: { error?: string } | null = null;
  try {
    data = JSON.parse(text);
  } catch {
    // non-JSON response (for example a CDN error page)
  }
  if (!resp.ok) {
    throw new Error(data?.error ?? `HTTP ${resp.status}`);
  }
  return data as T;
}

// ── Sub-components ────────────────────────────────────────────────────────────

function StatusIcon({ status }: { status: QuestionStatus }) {
  if (status === "pending") return <span style={{ color: "#aaa" }}>○</span>;
  if (status === "answering") return <span style={{ color: "#f90" }}>⟳</span>;
  if (status === "grading") return <span style={{ color: "#f90" }}>⟳</span>;
  if (status === "error") return <span style={{ color: "#e44" }}>✕</span>;
  return null; // "done" — rendered by pass/fail below
}

function HalfBadge({ half }: { half: "lesson" | "hidden" }) {
  const style: React.CSSProperties = {
    fontSize: "0.65rem",
    padding: "1px 6px",
    borderRadius: 4,
    fontWeight: 600,
    letterSpacing: "0.04em",
    background: half === "hidden" ? "#2a4a7f" : "#2a5a3a",
    color: "#fff",
    marginLeft: 8,
    verticalAlign: "middle",
  };
  return <span style={style}>{half === "hidden" ? "HIDDEN" : "LESSON"}</span>;
}

function QuestionRow({ qs, index }: { qs: QuestionState; index: number }) {
  const { question, status, grade, errorMsg } = qs;
  const passColor =
    grade?.pass === true ? "#3c3" : grade?.pass === false ? "#e44" : undefined;

  return (
    <div
      style={{
        padding: "10px 14px",
        borderRadius: 8,
        marginBottom: 8,
        background: "var(--row-bg, rgba(255,255,255,0.04))",
        border: `1px solid ${passColor ?? "#333"}`,
        display: "flex",
        flexDirection: "column",
        gap: 4,
      }}
    >
      <div style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
        <span style={{ fontSize: "0.75rem", color: "#888", minWidth: 24 }}>
          {index + 1}.
        </span>
        <span
          style={{
            fontSize: "0.78rem",
            color: "#bbb",
            textTransform: "uppercase",
            letterSpacing: "0.06em",
            minWidth: 70,
          }}
        >
          {question.type}
        </span>
        <span style={{ flex: 1, fontSize: "0.9rem" }}>{question.question}</span>
        <HalfBadge half={question.half} />
        <span style={{ minWidth: 20, textAlign: "center" }}>
          {status !== "done" ? (
            <StatusIcon status={status} />
          ) : grade ? (
            <span style={{ color: passColor, fontWeight: 700 }}>
              {grade.pass ? "✓" : "✕"}
            </span>
          ) : null}
        </span>
      </div>

      {status === "done" && grade && (
        <div
          style={{
            fontSize: "0.8rem",
            color: passColor,
            paddingLeft: 32,
          }}
        >
          {grade.reason}
        </div>
      )}

      {status === "error" && errorMsg && (
        <div style={{ fontSize: "0.8rem", color: "#e88", paddingLeft: 32 }}>
          {errorMsg}
        </div>
      )}

      {status === "done" && qs.answer && qs.answer.pagesRead.length > 0 && (
        <div style={{ fontSize: "0.75rem", color: "#888", paddingLeft: 32 }}>
          Pages read:{" "}
          {qs.answer.pagesRead.map((p, i) => (
            <a
              key={i}
              href={p}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#66aaff", marginRight: 8, wordBreak: "break-all" }}
            >
              {new URL(p).pathname}
            </a>
          ))}
        </div>
      )}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function Home() {
  const [url, setUrl] = useState("");
  const [runStatus, setRunStatus] = useState<RunStatus>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [questionStates, setQuestionStates] = useState<QuestionState[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);

  // Derived: score on hidden half only
  const hiddenStates = questionStates.filter(
    (qs) => qs.question.half === "hidden" && qs.status === "done" && qs.grade
  );
  const hiddenTotal = questionStates.filter(
    (qs) => qs.question.half === "hidden"
  ).length;
  const hiddenPassed = hiddenStates.filter((qs) => qs.grade?.pass).length;
  const totalDone = questionStates.filter((qs) => qs.status === "done" || qs.status === "error").length;

  const updateQS = useCallback(
    (index: number, patch: Partial<QuestionState>) => {
      setQuestionStates((prev) => {
        const next = [...prev];
        next[index] = { ...next[index], ...patch };
        return next;
      });
    },
    []
  );

  const handleRun = useCallback(async () => {
    if (!url.trim()) return;

    setRunStatus("generating");
    setErrorMsg("");
    setQuestionStates([]);
    setCurrentIndex(0);

    // 1. Generate questions
    const docsUrl = url.trim();
    let questions: Question[];
    try {
      const data = await apiPost<TestsResponse>("/api/tests", { url: docsUrl });
      questions = data.questions;
    } catch (err) {
      setRunStatus("error");
      setErrorMsg((err as Error).message);
      return;
    }

    // Initialise all question states as pending
    const initial: QuestionState[] = questions.map((q) => ({
      question: q,
      status: "pending",
    }));
    setQuestionStates(initial);
    setRunStatus("running");

    // 2. Run each question sequentially
    for (let i = 0; i < questions.length; i++) {
      setCurrentIndex(i);

      // --- Answer ---
      updateQS(i, { status: "answering" });
      let answerResult: AnswerResult;
      try {
        const ans = await apiPost<AnswerResponse>("/api/answer", {
          question: questions[i].question,
          url: docsUrl,
        });
        answerResult = {
          questionId: questions[i].id,
          answer: ans.answer,
          pagesRead: ans.pagesRead,
        };
        updateQS(i, { answer: answerResult, status: "grading" });
      } catch (err) {
        updateQS(i, {
          status: "error",
          errorMsg: "Answer failed: " + (err as Error).message,
        });
        continue;
      }

      // --- Grade ---
      try {
        const gr = await apiPost<GradeResponse>("/api/grade", {
          question: questions[i].question,
          keyFacts: questions[i].keyFacts,
          answer: answerResult.answer,
        });
        const gradeResult: GradeResult = {
          questionId: questions[i].id,
          pass: gr.pass,
          reason: gr.reason,
        };
        updateQS(i, { grade: gradeResult, status: "done" });
      } catch (err) {
        updateQS(i, {
          status: "error",
          errorMsg: "Grade failed: " + (err as Error).message,
        });
      }
    }

    setRunStatus("done");
  }, [url, updateQS]);

  const isRunning = runStatus === "generating" || runStatus === "running";
  const totalQuestions = questionStates.length || 12;
  const progressPct =
    questionStates.length === 0 ? 0 : (totalDone / questionStates.length) * 100;

  return (
    <main
      style={{
        maxWidth: 760,
        margin: "0 auto",
        padding: "3rem 1.5rem",
        fontFamily: "var(--font-geist-sans), Arial, sans-serif",
      }}
    >
      {/* Header */}
      <h1
        style={{
          fontSize: "1.6rem",
          fontWeight: 700,
          marginBottom: "0.4rem",
          lineHeight: 1.2,
        }}
      >
        First Contact
      </h1>
      <p
        style={{
          color: "#888",
          fontSize: "0.9rem",
          marginBottom: "2rem",
          lineHeight: 1.5,
        }}
      >
        Paste a documentation URL. The agent reads it, generates 12 test
        questions, then tries to answer each one and grades itself. Only the
        hidden half counts toward the final score.
      </p>

      {/* Input row */}
      <div style={{ display: "flex", gap: 10, marginBottom: "1.5rem" }}>
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !isRunning && handleRun()}
          placeholder="https://docs.example.com/guide"
          disabled={isRunning}
          style={{
            flex: 1,
            padding: "10px 14px",
            fontSize: "0.95rem",
            borderRadius: 8,
            border: "1px solid #444",
            background: "#111",
            color: "#eee",
            outline: "none",
          }}
        />
        <button
          onClick={handleRun}
          disabled={isRunning || !url.trim()}
          style={{
            padding: "10px 24px",
            fontSize: "0.95rem",
            fontWeight: 600,
            borderRadius: 8,
            border: "none",
            background: isRunning ? "#555" : "#2563eb",
            color: "#fff",
            cursor: isRunning ? "not-allowed" : "pointer",
            whiteSpace: "nowrap",
          }}
        >
          {runStatus === "generating"
            ? "Generating…"
            : runStatus === "running"
            ? "Running…"
            : "Run"}
        </button>
      </div>

      {/* Top-level error */}
      {runStatus === "error" && errorMsg && (
        <div
          style={{
            padding: "12px 16px",
            borderRadius: 8,
            background: "#3a1010",
            border: "1px solid #e44",
            color: "#f88",
            marginBottom: "1.5rem",
            fontSize: "0.9rem",
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Progress */}
      {(runStatus === "running" || runStatus === "generating") && (
        <div style={{ marginBottom: "1.5rem" }}>
          <div
            style={{
              height: 6,
              borderRadius: 3,
              background: "#222",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                height: "100%",
                width: `${runStatus === "generating" ? 5 : progressPct}%`,
                background: "#2563eb",
                transition: "width 0.3s ease",
              }}
            />
          </div>
          <p style={{ fontSize: "0.78rem", color: "#888", marginTop: 6 }}>
            {runStatus === "generating"
              ? "Generating questions from docs…"
              : `Answering question ${Math.min(currentIndex + 1, totalQuestions)} of ${totalQuestions}`}
          </p>
        </div>
      )}

      {/* Question list */}
      {questionStates.length > 0 && (
        <div style={{ marginBottom: "2rem" }}>
          {questionStates.map((qs, i) => (
            <QuestionRow key={qs.question.id} qs={qs} index={i} />
          ))}
        </div>
      )}

      {/* Final score */}
      {runStatus === "done" && hiddenTotal > 0 && (
        <div
          style={{
            padding: "20px 24px",
            borderRadius: 12,
            border: "1px solid #2563eb",
            background: "rgba(37,99,235,0.08)",
          }}
        >
          <div style={{ fontSize: "0.8rem", color: "#888", marginBottom: 4 }}>
            Hidden half score
          </div>
          <div style={{ fontSize: "2.5rem", fontWeight: 800, lineHeight: 1 }}>
            {hiddenPassed}
            <span style={{ fontSize: "1.5rem", color: "#888" }}>
              &nbsp;/ {hiddenTotal}
            </span>
          </div>
          <div style={{ fontSize: "0.85rem", color: "#888", marginTop: 8 }}>
            {Math.round((hiddenPassed / hiddenTotal) * 100)}% pass rate on the{" "}
            {hiddenTotal} hidden questions. Lesson half not scored.
          </div>
        </div>
      )}
    </main>
  );
}
