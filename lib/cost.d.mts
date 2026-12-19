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
export function formatRates(model: CuratedModel): string;
