// Curated Bedrock model catalog and exact cost math. Plain ESM: used by the server and the browser.
// Rates are us-east-1 on-demand USD per 1M tokens.

export const DEFAULT_MODEL_KEY = "haiku-4-5";

export const CURATED_MODELS = Object.freeze({
  "haiku-4-5": Object.freeze({
    key: "haiku-4-5",
    label: "Claude Haiku 4.5",
    envVar: "BEDROCK_MODEL_ID",
    defaultModelId: "us.anthropic.claude-haiku-4-5-20251001-v1:0",
    inputPerMillion: 1.1,
    outputPerMillion: 5.5,
  }),
  "nova-pro": Object.freeze({
    key: "nova-pro",
    label: "Amazon Nova Pro",
    envVar: "NOVA_PRO_BEDROCK_MODEL_ID",
    defaultModelId: "us.amazon.nova-pro-v1:0",
    inputPerMillion: 0.8,
    outputPerMillion: 3.2,
  }),
  "nova-lite": Object.freeze({
    key: "nova-lite",
    label: "Amazon Nova Lite",
    envVar: "NOVA_LITE_BEDROCK_MODEL_ID",
    defaultModelId: "us.amazon.nova-lite-v1:0",
    inputPerMillion: 0.06,
    outputPerMillion: 0.24,
  }),
});

export const CURATED_MODEL_KEYS = Object.freeze(Object.keys(CURATED_MODELS));

/**
 * Strict allowlist lookup. An omitted key (undefined) means the default model.
 * Anything else that is not a curated key returns null; arbitrary model IDs are never accepted.
 */
export function resolveCuratedModel(modelKey) {
  const key = modelKey === undefined ? DEFAULT_MODEL_KEY : modelKey;
  if (typeof key !== "string" || !Object.hasOwn(CURATED_MODELS, key)) return null;
  return CURATED_MODELS[key];
}

/** The Bedrock model ID for a curated model: its env var when set, else the built-in default. */
export function bedrockModelIdFor(model, env = {}) {
  const fromEnv = env[model.envVar];
  return typeof fromEnv === "string" && fromEnv.trim() ? fromEnv.trim() : model.defaultModelId;
}

const isCount = (n) => Number.isSafeInteger(n) && n >= 0;

/**
 * Exact USD cost from real token counts. Rates are held as integer hundredths of a dollar per
 * 1M tokens, so the sum is an exact integer and is divided once at the end.
 */
export function calculateCostUsd(modelKey, inputTokens, outputTokens) {
  const model = resolveCuratedModel(modelKey);
  if (!model || modelKey === undefined) throw new Error(`Unknown model key: ${String(modelKey)}`);
  if (!isCount(inputTokens) || !isCount(outputTokens)) {
    throw new Error("Token counts must be non-negative integers");
  }
  const inRate = Math.round(model.inputPerMillion * 100);
  const outRate = Math.round(model.outputPerMillion * 100);
  return (inputTokens * inRate + outputTokens * outRate) / 1e8;
}

/** Formats a USD cost: $0.0042 under $0.01, $0.024 under $1, $1.25 from $1 up. */
export function formatCostUsd(costUsd) {
  const c = Number.isFinite(costUsd) && costUsd > 0 ? costUsd : 0;
  if (c === 0) return "$0.00";
  if (c < 0.01) return `$${c.toFixed(4)}`;
  if (c < 1) return `$${c.toFixed(3)}`;
  return `$${c.toFixed(2)}`;
}

/** Rate line for a model, for example "$1.10 in / $5.50 out per 1M tokens". */
export function formatRates(model) {
  return `$${model.inputPerMillion.toFixed(2)} in / $${model.outputPerMillion.toFixed(2)} out per 1M tokens`;
}
