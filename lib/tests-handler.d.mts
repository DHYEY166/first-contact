import type { createDeadline } from "./question-set.mjs";
export const ROUTE_BUDGET_MS: number;
export interface HandlerDeps<L extends { byok: unknown }> {
  readPayload(request: Request): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; response: Response }>;
  resolveLlm(request: Request): { ok: true; llm: L } | { ok: false; response: Response };
  consumeQuota(
    request: Request,
    signal: AbortSignal
  ): Promise<Response | null | { response: Response | null; refund: (() => Promise<void>) | null }>;
  fetchDocs(url: string, signal: AbortSignal): Promise<{ text: string; domain: string }>;
  build(llm: L, dl: ReturnType<typeof createDeadline>, text: string): Promise<{ questions: unknown[]; backfill: unknown[] }>;
  usage(llm: L): unknown;
  fatalResponse(err: unknown): Response | null;
}
export function handleTests<L extends { byok: unknown }>(a: {
  request: Request;
  budgetMs?: number;
  graceMs?: number;
  deps: HandlerDeps<L>;
}): Promise<Response>;
