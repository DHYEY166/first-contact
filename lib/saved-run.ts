// Shapes and helpers for saved runs. Pure code: safe in client and server components.
import type { LeakResult } from "@/lib/leak-check.mjs";
import { resolveCuratedModel, type ModelKey } from "@/lib/cost.mjs";
import { isByokProvider, parseModelId, type ByokInfo } from "@/lib/byok.mjs";
import type { Question, Usage } from "@/types";

export interface QResult {
  answer?: string;
  pass?: boolean;
  reason?: string;
}

/** Exact token and cost totals across every API call in a run. costUsd is null for a BYOK run on a model without an exact rate (unpriced). */
export interface RunCost {
  costUsd: number | null;
  inputTokens: number;
  outputTokens: number;
}

/** The report_json extras of a saved run. Older saved runs do not have them. */
export interface ReportMeta {
  agentModel?: ModelKey;
  /** Provider and model ID of a BYOK run. Never the key. */
  byok?: ByokInfo;
  runCost?: RunCost;
}

/** Adds one call's usage to a run total. Cost is rounded to 1e-8 USD, the exact unit of the rate math. */
export function addUsage(total: RunCost | undefined, u: Usage): RunCost {
  const t: RunCost = total ?? { costUsd: u.costUsd === null ? null : 0, inputTokens: 0, outputTokens: 0 };
  return {
    costUsd: t.costUsd === null || u.costUsd === null ? null : Math.round((t.costUsd + u.costUsd) * 1e8) / 1e8,
    inputTokens: t.inputTokens + u.inputTokens,
    outputTokens: t.outputTokens + u.outputTokens,
  };
}

// The runs table has no column for report_json and takes no migration, so the extras travel inside the
// existing before_results jsonb object under a reserved key that no question id can use.
export const REPORT_KEY = "__report";

const isCount = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0;

/** Reads agentModel and runCost out of a saved run. Missing or malformed data gives an empty result. */
export function readReportMeta(beforeResults: unknown): ReportMeta {
  const raw = (beforeResults as Record<string, unknown> | null | undefined)?.[REPORT_KEY] as
    | { agentModel?: unknown; byok?: { provider?: unknown; modelId?: unknown }; runCost?: Partial<Record<keyof RunCost, unknown>> }
    | undefined;
  if (!raw || typeof raw !== "object") return {};
  const meta: ReportMeta = {};
  if (typeof raw.agentModel === "string" && resolveCuratedModel(raw.agentModel)) {
    meta.agentModel = raw.agentModel as ModelKey;
  }
  const b = raw.byok;
  if (b && typeof b === "object" && isByokProvider(b.provider) && parseModelId(b.modelId)) {
    meta.byok = { provider: b.provider, modelId: parseModelId(b.modelId)! };
  }
  const c = raw.runCost;
  if (c && (isCount(c.costUsd) || (meta.byok && c.costUsd === null)) && isCount(c.inputTokens) && isCount(c.outputTokens)) {
    meta.runCost = { costUsd: c.costUsd as number | null, inputTokens: c.inputTokens, outputTokens: c.outputTokens };
  }
  return meta;
}

/** The per-question results of a saved run, without the report extras. */
export function questionResults(beforeResults: Record<string, unknown>): Record<string, QResult> {
  const { [REPORT_KEY]: _meta, ...rest } = beforeResults;
  return rest as Record<string, QResult>;
}

/** A finished (or in-progress) run as the home page holds it. */
export interface RunData {
  url: string;
  questions?: Question[];
  before: Record<string, QResult>;
  after: Record<string, QResult>;
  lesson?: string;
  /** Curated model that answered the hidden questions. */
  agentModel?: ModelKey;
  /** Provider and model ID when the run used the caller's own key. The key itself is never kept here. */
  byok?: ByokInfo;
  /** Totals over every API call of this run. */
  runCost?: RunCost;
  /** Overlap check per hidden question: which key facts the lesson repeats. */
  leak?: { questionId: string; results: LeakResult[] }[];
}

/** Row sent to public.runs on save (owner_id is filled in by the database). */
export interface RunInsert {
  id: string;
  docs_url: string;
  questions: Question[];
  /** Question results, plus the reserved REPORT_KEY entry holding agentModel (or byok provider and model ID) and runCost. */
  before_results: Record<string, unknown>;
  after_results: Record<string, QResult>;
  lesson: string;
  overlap: { questionId: string; results: LeakResult[] }[];
  before_score: number;
  after_score: number;
  hidden_total: number;
  clean_before: number;
  clean_after: number;
  clean_total: number;
  overlap_count: number;
}

/** What public.get_run(id) returns. */
export interface SavedRun extends Omit<RunInsert, "id"> {
  id: string;
  created_at: string;
}

/** What the "My runs" list reads. */
export type RunSummary = Pick<
  SavedRun,
  | "id"
  | "docs_url"
  | "before_score"
  | "after_score"
  | "hidden_total"
  | "clean_before"
  | "clean_after"
  | "clean_total"
  | "overlap_count"
  | "created_at"
>;

export const SUMMARY_COLUMNS =
  "id, docs_url, before_score, after_score, hidden_total, clean_before, clean_after, clean_total, overlap_count, created_at";

/** True once the run has everything a report needs. */
export function isFinished(d: RunData): boolean {
  if (!d.questions || d.lesson === undefined || !d.leak) return false;
  const hidden = d.questions.filter((q) => q.half === "hidden");
  return (
    hidden.length > 0 &&
    hidden.every((q) => d.before[q.id]?.pass !== undefined && d.after[q.id]?.pass !== undefined)
  );
}

/**
 * Postgres jsonb and text reject NUL and lone surrogates (22P05, or a 400 from the Data API), which a
 * model answer or a lesson cut mid-character can contain. Strip NUL and replace lone surrogates so a
 * save cannot fail on the text itself.
 */
export function cleanText(s: string): string {
  return s.replace(/\u0000/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "\ufffd");
}

function cleanDeep<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "string" ? cleanText(v) : v))) as T;
}

/** Same arithmetic the home page shows: a hidden question "overlaps" when the lesson repeats one of its key facts. */
export function buildInsert(d: RunData, id: string): RunInsert | null {
  if (!isFinished(d)) return null;
  const hidden = d.questions!.filter((q) => q.half === "hidden");
  const overlaps = (qid: string) =>
    (d.leak!.find((l) => l.questionId === qid)?.results ?? []).some((r) => r.leaked);
  const clean = hidden.filter((q) => !overlaps(q.id));
  const count = (which: "before" | "after", list: Question[]) =>
    list.filter((q) => d[which][q.id]?.pass).length;
  return {
    id,
    docs_url: cleanText(d.url),
    questions: cleanDeep(d.questions!),
    before_results: {
      ...cleanDeep(d.before),
      ...(d.agentModel || d.byok || d.runCost
        ? { [REPORT_KEY]: { agentModel: d.agentModel, byok: d.byok, runCost: d.runCost } }
        : {}),
    },
    after_results: cleanDeep(d.after),
    lesson: cleanText(d.lesson!),
    overlap: cleanDeep(d.leak!),
    before_score: count("before", hidden),
    after_score: count("after", hidden),
    hidden_total: hidden.length,
    clean_before: count("before", clean),
    clean_after: count("after", clean),
    clean_total: clean.length,
    overlap_count: hidden.length - clean.length,
  };
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** 12 random base62 characters from the browser's CSPRNG (about 71 bits): the link is the secret. */
export function newRunId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  // 248 is the largest multiple of 62 under 256, so values >= 248 are redrawn to avoid modulo bias.
  let out = "";
  let i = 0;
  while (out.length < 12) {
    if (i >= bytes.length) {
      crypto.getRandomValues(bytes);
      i = 0;
    }
    const b = bytes[i++];
    if (b < 248) out += ALPHABET[b % 62];
  }
  return out;
}

export const RUN_ID_RE = /^[A-Za-z0-9]{12}$/;

// A finished run waits in sessionStorage so it survives sign-in, a reload or a visit to /runs.
const PENDING_KEY = "fc.pendingRun";

export function stashPendingRun(d: RunData): void {
  try {
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(d));
  } catch {
    // Storage full or blocked: the run stays on screen, it just will not survive a reload.
  }
}

export function readPendingRun(): RunData | null {
  try {
    const raw = sessionStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as RunData;
    return d && typeof d.url === "string" && isFinished(d) ? d : null;
  } catch {
    return null;
  }
}

export function clearPendingRun(): void {
  try {
    sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // Nothing to clear.
  }
}
