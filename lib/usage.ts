// Server-side only. Builds the `usage` block that every LLM route returns.
import { calculateCostUsd, type ModelKey } from "@/lib/cost.mjs";
import type { TokenUsage } from "@/lib/bedrock";
import type { Llm } from "@/lib/llm";
import type { Usage } from "@/types";
/**
 * Hosted runs get the exact Bedrock USD cost for `modelKey`. BYOK runs get real token counts,
 * costUsd null and billing "byok", because the provider bills the caller's own key.
 */
export function buildUsage(modelKey: ModelKey, tokens: TokenUsage, llm?: Llm): Usage {
  if (llm?.byok) {
    return {
      modelKey: llm.byok.modelId,
      provider: llm.byok.provider,
      inputTokens: tokens.inputTokens,
      outputTokens: tokens.outputTokens,
      costUsd: null,
      billing: "byok",
    };
  }
  return {
    modelKey,
    inputTokens: tokens.inputTokens,
    outputTokens: tokens.outputTokens,
    costUsd: calculateCostUsd(modelKey, tokens.inputTokens, tokens.outputTokens),
  };
}
