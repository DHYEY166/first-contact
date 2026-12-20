export type ModelKey = "haiku-4-5" | "nova-pro" | "nova-lite";
export interface CuratedModel {
  readonly key: ModelKey;
  readonly label: string;
  readonly envVar: string;
  readonly defaultModelId: string;
  readonly inputPerMillion: number;
  readonly outputPerMillion: number;
}
export const DEFAULT_MODEL_KEY: ModelKey;
export const CURATED_MODELS: Readonly<Record<ModelKey, CuratedModel>>;
export const CURATED_MODEL_KEYS: readonly ModelKey[];
export function resolveCuratedModel(modelKey?: unknown): CuratedModel | null;
export function bedrockModelIdFor(model: CuratedModel, env?: Record<string, string | undefined>): string;
export function calculateCostUsd(modelKey: string, inputTokens: number, outputTokens: number): number;
export function formatCostUsd(costUsd: number): string;
export function formatRates(model: { inputPerMillion: number; outputPerMillion: number }): string;
export interface ByokPrice {
  readonly label: string;
  readonly inputPerMillion: number;
  readonly outputPerMillion: number;
  /** Set when the rate holds only up to a prompt size (a higher tier applies beyond it). */
  readonly note?: string;
}
export const BYOK_PRICING: Readonly<Record<"anthropic" | "openai" | "gemini" | "openrouter", Readonly<Record<string, ByokPrice>>>>;
export function lookupByokPrice(provider: string, modelId: string): ByokPrice | null;
/** Exact USD cost, or null when the model has no known rate. */
export function calculateByokCostUsd(provider: string, modelId: string, inputTokens: number, outputTokens: number): number | null;
