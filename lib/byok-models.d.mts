import type { ByokProvider } from "./byok.mjs";
export interface ByokModelOption {
  id: string;
  label: string;
  /** True for a curated preset with an exact USD rate. */
  curated: boolean;
}
export const MODELS_TIMEOUT_MS: number;
export const MAX_MODEL_LABEL_CHARS: number;
export const COMPAT_BASE_URLS: Readonly<{ openai: string; gemini: string; openrouter: string }>;
export const MODELS_URLS: Readonly<Record<ByokProvider, string>>;
export const OPENROUTER_TITLE: string;
export function modelsRequestHeaders(provider: ByokProvider, apiKey: string): Record<string, string>;
export function buildModelList(provider: ByokProvider, body: unknown): ByokModelOption[];
export function parseModelsRequest(
  body: unknown
): { ok: true; provider: ByokProvider; apiKey: string } | { ok: false; status: 400; error: string };
export function fetchByokModels(
  provider: ByokProvider,
  apiKey: string,
  options?: { fetchImpl?: typeof fetch; timeoutMs?: number }
): Promise<{ ok: true; models: ByokModelOption[] } | { ok: false; status: 401 | 502; error: string }>;
