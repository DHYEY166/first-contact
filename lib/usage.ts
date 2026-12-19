// Server-side only. Builds the `usage` block that every LLM route returns.
import { calculateCostUsd, type ModelKey } from "@/lib/cost.mjs";
import type { TokenUsage } from "@/lib/bedrock";
import type { Usage } from "@/types";

export function buildUsage(modelKey: ModelKey, tokens: TokenUsage): Usage {
  return {
    modelKey,
    inputTokens: tokens.inputTokens,
    outputTokens: tokens.outputTokens,
    costUsd: calculateCostUsd(modelKey, tokens.inputTokens, tokens.outputTokens),
  };
}
