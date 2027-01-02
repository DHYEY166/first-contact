// Model-output schemas for /api/tests. They live here (not in the route file) so node:test can import them.
//
// Two rules for these schemas, because providers with native JSON-schema output (for example Anthropic) skip
// optional fields entirely:
//   1. Fields the pipeline needs are REQUIRED. "Nothing to report" is an empty array, never a missing field.
//   2. keyFacts comes before evidence, so the model writes the facts first and then copies their exact text
//      into the evidence entries. The other order made the model reword facts after writing the quotes.
import { z } from "zod";
export const RawQuestionSchema = z.object({
  type: z.enum(["setup", "everyday", "config", "errors", "limits", "trap"]),
  question: z.string().describe("The question text"),
  keyFacts: z.array(z.string()).describe("1 to 4 short facts a correct answer must include, each one directly asked for by the question"),
  evidence: z
    .array(
      z.object({
        fact: z.number().describe("The 1-based number of the key fact in keyFacts that the quote supports (1 for the first key fact)"),
        quote: z.string().describe("A verbatim passage from the documentation that supports the fact"),
      })
    )
    .describe(
      "One verbatim documentation quote per key fact, written after keyFacts and naming the fact by its number. An empty array is fine when the documentation has no passage that supports a fact"
    ),
});
export const GenerateSchema = z.object({ questions: z.array(RawQuestionSchema) });
export const VerifySchema = z.object({
  results: z.array(
    z.object({
      i: z.number().int().describe("The item number"),
      aligned: z.boolean(),
      evidenceSupport: z
        .array(z.object({ fact: z.number().int().describe("The key fact's number"), supported: z.boolean() }))
        .describe(
          "For each key fact that has a quote: whether the quote states or directly supports the fact. An empty array is fine when no key fact has a quote"
        ),
      unaskedFacts: z.array(z.number().int()).optional().describe("Numbers of key facts the question does not ask for"),
      why: z.string().describe("A short reason when aligned is false; an empty string when aligned is true"),
    })
  ),
});
