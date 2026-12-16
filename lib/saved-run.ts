// Shapes and helpers for saved runs. Pure code: safe in client and server components.
import type { LeakResult } from "@/lib/leak-check.mjs";
import type { Question } from "@/types";

export interface QResult {
  answer?: string;
  pass?: boolean;
  reason?: string;
}

/** A finished (or in-progress) run as the home page holds it. */
export interface RunData {
  url: string;
  questions?: Question[];
  before: Record<string, QResult>;
  after: Record<string, QResult>;
  lesson?: string;
  /** Overlap check per hidden question: which key facts the lesson repeats. */
  leak?: { questionId: string; results: LeakResult[] }[];
}

/** Row sent to public.runs on save (owner_id is filled in by the database). */
export interface RunInsert {
  id: string;
  docs_url: string;
  questions: Question[];
  before_results: Record<string, QResult>;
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
    before_results: cleanDeep(d.before),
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
