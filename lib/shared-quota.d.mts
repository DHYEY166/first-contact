import type { QuotaIdentity, QuotaStatus } from "./quota.mjs";
export const DB_TIMEOUT_MS: number;
export const QUOTA_UNAVAILABLE_MESSAGE: string;
export class QuotaUnavailableError extends Error {
  detail: string;
  constructor(detail: string);
}
export function identityKey(identity: QuotaIdentity, secret: string | undefined): string;
export interface SharedQuota {
  peek(identity: QuotaIdentity, signal?: AbortSignal): Promise<QuotaStatus>;
  consume(identity: QuotaIdentity): Promise<{ ok: boolean } & QuotaStatus>;
  refund(identity: QuotaIdentity): Promise<{ used: number }>;
}
export function createSharedQuota(o: {
  rpc: (fn: string, args: Record<string, unknown>, signal: AbortSignal) => PromiseLike<{ data: unknown; error: unknown }>;
  /** Required. Without it every call throws QuotaUnavailableError. */
  secret: string | undefined;
  timeoutMs?: number;
}): SharedQuota;
export type ConsumeHostedResult =
  | { bypass: true }
  | { bypass: false; consumed: false }
  | { bypass: false; consumed: true; result: { ok: boolean } & QuotaStatus; identity: QuotaIdentity };
export function consumeHostedShared(a: {
  shared: SharedQuota;
  headers: { keys(): Iterable<string> };
  identify: () => Promise<QuotaIdentity>;
  signal?: AbortSignal;
}): Promise<ConsumeHostedResult>;
export function quotaUnavailableResponse(): Response;
export function consumeHostedOrReject(a: {
  shared: SharedQuota;
  headers: { keys(): Iterable<string> };
  identify: () => Promise<QuotaIdentity>;
  signal?: AbortSignal;
  log?: (err: unknown) => void;
  logRefund?: (err: unknown) => void;
}): Promise<{ response: Response | null; refund: (() => Promise<void>) | null }>;
