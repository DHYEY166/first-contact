export type ByokProvider = "anthropic" | "openai" | "gemini" | "openrouter";
export interface ByokConfig {
  provider: ByokProvider;
  modelId: string;
  apiKey: string;
}
/** What a run keeps and saves about a BYOK run. Never includes the key. */
export interface ByokInfo {
  provider: ByokProvider;
  modelId: string;
}
export type ByokValidation =
  | { ok: true; byok: ByokConfig | null }
  | { ok: false; status: 400; error: string };
export const BYOK_PROVIDERS: readonly ByokProvider[];
export const BYOK_PROVIDER_LABELS: Readonly<Record<ByokProvider, string>>;
export const BYOK_HEADERS: Readonly<{ provider: "x-byok-provider"; model: "x-byok-model"; apiKey: "x-byok-api-key" }>;
export const BYOK_MODEL_PRESETS: Readonly<Record<ByokProvider, readonly string[]>>;
export const MODEL_ID_RE: RegExp;
export const MAX_MODEL_ID_CHARS: number;
export const MAX_API_KEY_CHARS: number;
export function isByokProvider(value: unknown): value is ByokProvider;
export function parseModelId(value: unknown): string | null;
export function validateByokRequest(headers: { get(name: string): string | null }): ByokValidation;
export function acceptsSamplingParams(provider: ByokProvider, modelId: string): boolean;
export function modelNotFoundMessage(provider: ByokProvider, modelId: string): string;
export function rejectedKeyMessage(provider: ByokProvider): string;
export function describeProviderError(
  provider: ByokProvider,
  modelId: string,
  statusCode: number | undefined,
  detail?: string
): string;
export const MAX_PROVIDER_DETAIL_CHARS: number;
export function extractProviderMessage(responseBody: unknown, apiKey: string): string;
export function createThinkingGuard(): <M extends { role: string; content: unknown }>(prompt: M[]) => M[];
export function dropBlankAssistantText<M extends { role: string; content: unknown }>(prompt: M[]): M[];
export function redactSecret(text: string, secret: string): string;
export function redactErrorMessage<T>(err: T, secret: string): T | Error;
