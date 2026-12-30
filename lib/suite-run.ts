// Browser-side runner for one URL of a Docs Suite. It follows the same request flow as the single-URL
// home page (/api/tests -> /api/answer -> /api/grade -> /api/lesson -> /api/answer -> /api/grade, then
// a save to the runs table), one request at a time, so no server route runs long. Unlike the
// single-URL page it never skips the lesson on a 6/6 cold score, because every URL needs a saved run.
import { BYOK_HEADERS, type ByokInfo } from "@/lib/byok.mjs";
import { DEFAULT_MODEL_KEY, type ModelKey } from "@/lib/cost.mjs";
import { leakCheck } from "@/lib/leak-check.mjs";
import { getBackend } from "@/lib/backend";
import { ApiError, post, toBase64 } from "@/lib/client-api";
import { addUsage, buildInsert, newRunId, type RunData } from "@/lib/saved-run";
import type { AnswerResponse, GradeResponse, LessonResponse, TestsResponse, Usage } from "@/types";
import type { SuiteStoredItem } from "@/lib/saved-suite";

export type SuiteStep = "tests" | "before" | "lesson" | "after" | "saving";
export const STEP_LABELS: Record<SuiteStep, string> = {
  tests: "Writing questions",
  before: "Answering without the lesson",
  lesson: "Writing the lesson",
  after: "Answering with the lesson",
  saving: "Saving the run",
};

export class CancelledError extends Error {
  constructor() {
    super("Cancelled");
  }
}

export interface SuiteRunConfig {
  /** Hosted curated model. Ignored when byok is set. */
  agentModel?: ModelKey;
  byok?: ByokInfo;
  /** BYOK key, from memory only. */
  apiKey: string;
}
export interface SuiteRunHooks {
  onStep: (step: SuiteStep) => void;
  onNotice: (msg: string) => void;
  /** Checked before every request, so Cancel takes effect after the request in flight. */
  isCancelled: () => boolean;
}
export interface SuiteRunResult {
  runId: string;
  cleanBefore: number;
  cleanAfter: number;
  cleanTotal: number;
}

/** Runs the whole test for one docs URL and saves it as a run. Throws ApiError or CancelledError. */
export async function runDocsUrl(url: string, cfg: SuiteRunConfig, hooks: SuiteRunHooks): Promise<SuiteRunResult> {
  const agentModel = cfg.agentModel ?? DEFAULT_MODEL_KEY;
  const headers = (): Record<string, string> => {
    if (!cfg.byok) return {};
    if (!cfg.apiKey.trim()) throw new ApiError("Enter your API key to continue.", "auth");
    return {
      [BYOK_HEADERS.provider]: cfg.byok.provider,
      [BYOK_HEADERS.model]: cfg.byok.modelId,
      [BYOK_HEADERS.apiKey]: cfg.apiKey.trim(),
    };
  };
  const data: RunData = cfg.byok
    ? { url, before: {}, after: {}, byok: cfg.byok }
    : { url, before: {}, after: {}, agentModel };
  const call = <T,>(path: string, body: unknown) => {
    if (hooks.isCancelled()) throw new CancelledError();
    return post<T>(path, body, hooks.onNotice, headers());
  };
  const track = (u: Usage | undefined) => {
    if (u) data.runCost = addUsage(data.runCost, u);
  };

  const answerHidden = async (which: "before" | "after") => {
    for (const q of data.questions!.filter((x) => x.half === "hidden")) {
      const a = await call<AnswerResponse>("/api/answer", {
        question: q.question,
        url,
        startMode: "home",
        ...(cfg.byok ? {} : { modelKey: agentModel }),
        ...(which === "after" && data.lesson ? { lesson: data.lesson } : {}),
      });
      track(a.usage);
      const g = await call<GradeResponse>("/api/grade", { question: q.question, keyFacts: q.keyFacts, answer: a.answer, ...(q.evidence?.length ? { evidence: q.evidence.map((e) => e.quote) } : {}) });
      track(g.usage);
      data[which][q.id] = { answer: a.answer, pass: g.pass, reason: g.reason };
    }
  };

  hooks.onStep("tests");
  const t = await call<TestsResponse>("/api/tests", { url });
  track(t.usage);
  const qs = t.questions;
  if (!Array.isArray(qs) || !qs.some((q) => q.half === "hidden") || !qs.some((q) => q.half === "lesson")) {
    throw new ApiError("The test generator returned an unexpected shape.", "other");
  }
  data.questions = qs;

  hooks.onStep("before");
  await answerHidden("before");

  hooks.onStep("lesson");
  const l = await call<LessonResponse>("/api/lesson", {
    url,
    questions: qs.filter((q) => q.half === "lesson").map((q) => ({ question: q.question, keyFacts: q.keyFacts })),
  });
  track(l.usage);
  data.lesson = l.lesson;
  data.leak = qs.filter((q) => q.half === "hidden").map((q) => ({ questionId: q.id, results: leakCheck(l.lesson, q.keyFacts) }));

  hooks.onStep("after");
  await answerHidden("after");

  hooks.onStep("saving");
  const runId = newRunId();
  const row = buildInsert(data, runId);
  const backend = getBackend();
  if (!row || !backend) throw new ApiError("Could not save this run.", "other");
  const { error } = await backend.from("runs").insert(row);
  if (error) {
    const status = (error as { status?: number }).status;
    throw new ApiError(
      status === 401 || status === 403 ? "Your session expired. Sign in again." : "Could not save this run.",
      "other",
      status
    );
  }
  return { runId, cleanBefore: row.clean_before, cleanAfter: row.clean_after, cleanTotal: row.clean_total };
}

/** Saves the finished suite through POST /api/suites. Returns the new suite id. */
export async function saveSuite(args: { name: string; agentModel: string; items: SuiteStoredItem[] }): Promise<string> {
  let resp: Response;
  try {
    resp = await fetch("/api/suites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload: toBase64(JSON.stringify(args)) }),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Error("Could not reach the server to save the suite.");
  }
  const body = (await resp.json().catch(() => null)) as { id?: string; error?: string } | null;
  if (!resp.ok || !body?.id) throw new Error(body?.error ?? `Could not save the suite (HTTP ${resp.status}).`);
  return body.id;
}
