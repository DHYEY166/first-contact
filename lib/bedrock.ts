// Server-side only — never import from client components.
// Credentials come from the execution role's ambient environment (keyless).
import { createAmazonBedrock } from "@ai-sdk/amazon-bedrock";
import { fromNodeProviderChain } from "@aws-sdk/credential-providers";

const bedrock = createAmazonBedrock({
  region: process.env.BEDROCK_REGION,
  credentialProvider: fromNodeProviderChain(),
});

// BEDROCK_MODEL_ID is injected by the Amplify integration (--arn pins the model).
export const model = bedrock(process.env.BEDROCK_MODEL_ID!);

/** A Bedrock language model for an optional model ID override. No override means the default model. */
export function getModel(modelId?: string) {
  return modelId ? bedrock(modelId) : model;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

/**
 * Real token counts from a Bedrock reply (the Converse `usage` block, as the AI SDK reports it).
 * Missing counts become 0.
 */
export function readUsage(usage: { inputTokens?: number; outputTokens?: number } | undefined | null): TokenUsage {
  return { inputTokens: usage?.inputTokens ?? 0, outputTokens: usage?.outputTokens ?? 0 };
}

/** Running token total for one route call, including retried and rejected model calls. */
export class UsageMeter implements TokenUsage {
  inputTokens = 0;
  outputTokens = 0;
  add(usage: { inputTokens?: number; outputTokens?: number } | undefined | null): void {
    const u = readUsage(usage);
    this.inputTokens += u.inputTokens;
    this.outputTokens += u.outputTokens;
  }
}
