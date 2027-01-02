export interface QuestionLike {
  type: string;
  question: string;
  keyFacts: string[];
  evidence?: unknown;
}
export const QUESTION_TYPES: string[];
export const TYPE_GROUPS: string[][];
export const PER_TYPE: number;
export const TOTAL_QUESTIONS: number;
export const MAX_PER_TYPE: number;
export const MAX_TRIES: number;
export const SPARE: number;
export const RESERVE_TYPES: number;
export const MIN_TOPUP_MS: number;
export const MIN_CALL_MS: number;
export const CALL_MARGIN_MS: number;
export const GRACE_MS: number;
export const OUT_OF_TIME: string;
export const DEADLINE_MESSAGE: string;
export function norm(s: string): string;
export function cleanQuestion<Q extends QuestionLike>(q: Q): Q | null;
export function mapEvidenceFacts(
  item: { keyFacts?: unknown; evidence?: unknown },
  log?: (label: string, reason: string, raw: string) => void
): { fact: string; quote: string }[];
export function mergeGroups<Q extends QuestionLike>(groups: Q[][]): { accepted: Q[]; dropped: Q[] };
export interface BackfillEntry<Q> {
  slotType: string;
  question: Q;
}
export function backfillSlots<Q extends QuestionLike>(
  accepted: Q[],
  spares: Q[]
): { questions: Q[]; backfill: BackfillEntry<Q>[] } | null;
export interface BuildDeps<Q extends QuestionLike> {
  /** Absolute time in ms (like Date.now()) by which the set must be built. */
  deadline: number;
  /** The request's own signal. The builder also aborts every model call when the deadline passes. */
  signal?: AbortSignal;
  /** Called when the deadline timer fires, so the caller can abort its own controller. */
  abort?: () => void;
  generate(a: {
    label: string;
    request: Record<string, number>;
    accepted: Q[];
    rejected: string[];
    timeoutMs: number;
    signal: AbortSignal;
  }): Promise<Q[]>;
  verify(candidates: Q[], timeoutMs: number, signal: AbortSignal): Promise<Q[]>;
  isFatal?(err: unknown): boolean;
  log?(label: string, reason: string, raw: string): void;
  minTopupMs?: number;
  minCallMs?: number;
  graceMs?: number;
}
export function buildQuestionSet<Q extends QuestionLike>(
  deps: BuildDeps<Q>
): Promise<{ questions: Q[]; backfill: BackfillEntry<Q>[] }>;
export function createDeadline(budgetMs: number): { deadline: number; signal: AbortSignal; abort: () => void; dispose: () => void };
export function failureResponse(err: unknown): { status: number; body: { error: string } };
