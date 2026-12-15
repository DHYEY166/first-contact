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
