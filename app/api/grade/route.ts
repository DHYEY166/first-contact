import { z } from "zod";
import { generateStructured, isThrottle, isTimeout } from "@/lib/structured";
import { readPayload } from "@/lib/payload";
import { UsageMeter } from "@/lib/bedrock";
import { byokFatalResponse, resolveLlm } from "@/lib/llm";
import { buildUsage } from "@/lib/usage";
import { burstGuard } from "@/lib/quota-server";
import { gradePrompt, gradeSystem } from "@/lib/prompts.mjs";
import { capEvidence } from "@/lib/evidence.mjs";

export const maxDuration = 60;

const MAX_TRIES = 3;
const MODEL_TIMEOUT_MS = 30_000;
const ROUTE_BUDGET_MS = 55_000;
const VerdictSchema = z.object({
  pass: z.boolean().describe("true when the answer states every key fact the question asks for"),
  reason: z.string().describe("One sentence"),
});

export async function POST(request: Request): Promise<Response> {
  const parsed = await readPayload(request);
  if (!parsed.ok) return parsed.response;
  const resolved = resolveLlm(request);
  if (!resolved.ok) return resolved.response;
  const { llm } = resolved;
  const limited = await burstGuard(request, "grade", Boolean(llm.byok));
  if (limited) return limited;
  const { question, keyFacts, answer, evidence: rawEvidence } = parsed.data as {
    question?: unknown;
    keyFacts?: unknown;
    answer?: unknown;
    evidence?: unknown;
  };

  if (typeof question !== "string" || !question.trim()) {
    return Response.json({ error: "Missing question" }, { status: 400 });
  }
  if (
    !Array.isArray(keyFacts) ||
    keyFacts.length === 0 ||
    keyFacts.some((f) => typeof f !== "string")
  ) {
    return Response.json({ error: "Missing keyFacts" }, { status: 400 });
  }
  if (typeof answer !== "string" || !answer.trim()) {
    return Response.json({ error: "Missing answer" }, { status: 400 });
  }

  // Optional documentation quotes. Absent or empty: grading is exactly as it was without evidence.
  if (
    rawEvidence !== undefined &&
    rawEvidence !== null &&
    (!Array.isArray(rawEvidence) || rawEvidence.some((e) => typeof e !== "string"))
  ) {
    return Response.json({ error: "evidence must be an array of strings" }, { status: 400 });
  }
  const evidence = capEvidence(rawEvidence);
  const factsBlock = (keyFacts as string[]).map((f, i) => `${i + 1}. ${f}`).join("\n");

  const deadline = Date.now() + ROUTE_BUDGET_MS;
  const meter = new UsageMeter();
  let lastError = "";
  // A reply that does not fit the schema is retried; only throttling, timeouts or three bad replies fail.
  for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
    const ms = Math.min(MODEL_TIMEOUT_MS, deadline - Date.now() - 1_000);
    if (ms < 5_000) break;
    try {
      const verdict = await generateStructured({
        label: `grade#${attempt}`,
        schema: VerdictSchema,
        system: gradeSystem(evidence.length > 0),
        prompt: gradePrompt({ question, factsBlock, answer, evidence }),
        maxOutputTokens: 256,
        temperature: llm.temperature(0),
        timeoutMs: ms,
        meter,
        model: llm.model,
      });
      return Response.json({ pass: verdict.pass, reason: verdict.reason, usage: buildUsage("haiku-4-5", meter, llm) });
    } catch (err) {
      const rejected = byokFatalResponse(err);
      if (rejected) return rejected;
      lastError = (err as Error).message ?? "Unknown error";
      if (isThrottle(err)) return Response.json({ error: lastError }, { status: 502 });
      if (isTimeout(err)) return Response.json({ error: "Grader timed out" }, { status: 504 });
    }
  }
  return Response.json({ error: `Grader failed: ${lastError || "out of time"}` }, { status: 502 });
}
