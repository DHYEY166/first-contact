export interface QuotaIdentity {
  userId?: string | null;
  ip: string;
}
export interface QuotaStatus {
  limit: number;
  used: number;
  remaining: number;
  isSignedIn: boolean;
  resetsAt: string;
}
export type BurstRoute = "answer" | "grade" | "lesson";
export interface QuotaStore {
  peek(identity: QuotaIdentity): QuotaStatus;
  consume(identity: QuotaIdentity): { ok: boolean } & QuotaStatus;
  burst(identity: QuotaIdentity, route: BurstRoute): { ok: boolean; retryAfterSec: number };
}
export type HostedRunResult = { ok: true; bypass: true } | ({ bypass: false; ok: boolean } & QuotaStatus);
export const ANON_DAILY_LIMIT: number;
export const USER_DAILY_LIMIT: number;
export const BURST_WINDOW_MS: number;
export const BURST_LIMITS: Readonly<Record<BurstRoute, number>>;
export function hasByokHeaders(headers: { keys(): Iterable<string> }): boolean;
export function clientIp(headers: { get(name: string): string | null }): string;
export function utcDay(nowMs: number): string;
export function nextUtcMidnight(nowMs: number): string;
export function dailyLimitFor(isSignedIn: boolean): number;
export function quotaExceededMessage(isSignedIn: boolean): string;
export function createQuotaStore(options?: { now?: () => number; maxIdentities?: number }): QuotaStore;
export function consumeHostedRun(
  store: QuotaStore,
  headers: { keys(): Iterable<string> },
  identity: QuotaIdentity
): HostedRunResult;
export function consumeUnlessAborted<I, R>(a: {
  identify: () => Promise<I>;
  consume: (identity: I) => R | Promise<R>;
  signal?: AbortSignal;
}): Promise<{ consumed: false } | { consumed: true; result: R }>;
