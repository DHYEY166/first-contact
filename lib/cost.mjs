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
// ── Bring-your-own-key pricing ───────────────────────────────────────────────
// Exact list prices in USD per 1M tokens for the curated BYOK models, keyed by provider and then model ID.
// A model that is not listed here (a model loaded from the account, or a typed custom ID) has no exact
// rate: its runs record real token counts and an unpriced (null) cost. `note` marks a price tier that
// applies to prompts up to a size; the provider bills larger prompts at a higher rate.
// Sources: Anthropic, OpenAI and Google price pages; OpenRouter model list. Every preset ID was checked against the provider's live list or docs.
const price = (label, inputPerMillion, outputPerMillion, note) =>
  Object.freeze({ label, inputPerMillion, outputPerMillion, ...(note ? { note } : {}) });
export const BYOK_PRICING = Object.freeze({
  anthropic: Object.freeze({
    "claude-haiku-4-5-20251001": price("Claude Haiku 4.5", 1, 5),
    "claude-sonnet-4-6": price("Claude Sonnet 4.6", 3, 15),
    "claude-sonnet-5-5": price("Claude Sonnet 5.5", 2, 10),
    "claude-haiku-5-5": price("Claude Haiku 5.5", 0.1, 0.5, "prompts up to 100k tokens"),
  }),
  openai: Object.freeze({
    "gpt-6-luna": price("GPT-6 Luna", 0.1, 0.5, "short-context rate"),
    "gpt-6.1-terra": price("GPT-6.1 Terra", 1, 5, "short-context rate"),
    "gpt-6.2-sol": price("GPT-6.2 Sol", 2, 10, "short-context rate"),
  }),
  gemini: Object.freeze({
    "gemini-3.5-flash-lite": price("Gemini 3.5 Flash-Lite", 0.3, 2.5),
    "gemini-3.1-flash-lite": price("Gemini 3.1 Flash-Lite", 0.25, 1.5),
  }),
  openrouter: Object.freeze({
    "anthropic/claude-haiku-4.5": price("Claude Haiku 4.5", 1, 5),
    "openai/gpt-6-luna": price("GPT-6 Luna", 0.1, 0.5, "short-context rate"),
    "google/gemini-3.5-flash-lite": price("Gemini 3.5 Flash-Lite", 0.3, 2.5),
    "deepseek/deepseek-chat-v3-0324": price("DeepSeek V3 0324", 0.25, 1),
    "meta-llama/llama-3.3-70b-instruct": price("Llama 3.3 70B Instruct", 0.59, 0.79),
  }),
});
/** The exact rate entry for a BYOK model, or null when it has no known rate. Exact, case-sensitive match. */
export function lookupByokPrice(provider, modelId) {
  if (typeof provider !== "string" || typeof modelId !== "string") return null;
  if (!Object.hasOwn(BYOK_PRICING, provider)) return null;
  const table = BYOK_PRICING[provider];
  return Object.hasOwn(table, modelId) ? table[modelId] : null;
}
/**
 * Exact USD cost of a BYOK call from real token counts, or null when the model is not in the pricing
 * map (never 0, which would read as free). Rates are held as integer thousandths of a dollar per 1M
 * tokens, so the sum is an exact integer divided once at the end.
 */
export function calculateByokCostUsd(provider, modelId, inputTokens, outputTokens) {
  if (!isCount(inputTokens) || !isCount(outputTokens)) {
    throw new Error("Token counts must be non-negative integers");
  }
  const p = lookupByokPrice(provider, modelId);
  if (!p) return null;
  const inRate = Math.round(p.inputPerMillion * 1000);
  const outRate = Math.round(p.outputPerMillion * 1000);
  return (inputTokens * inRate + outputTokens * outRate) / 1e9;
}
