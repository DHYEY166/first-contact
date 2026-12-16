import { generateText } from "ai";
import { model } from "@/lib/bedrock";
import { readPayload } from "@/lib/payload";

export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const parsed = await readPayload(request);
  if (!parsed.ok) return parsed.response;
  const { question, keyFacts, answer } = parsed.data as {
    question?: unknown;
    keyFacts?: unknown;
    answer?: unknown;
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

  const factsBlock = (keyFacts as string[]).map((f, i) => `${i + 1}. ${f}`).join("\n");

  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 45_000);

  try {
    const result = await generateText({
      model,
      instructions: `You are a strict but fair grader. 
You will be given a question, a list of key facts a correct answer must address, and a candidate answer.
Decide whether the answer is a PASS or FAIL.

Rules:
- PASS if the answer addresses all key facts, even briefly or in different words.
- FAIL if one or more key facts are missing or directly contradicted.
- Reply with ONLY a JSON object: {"pass": true, "reason": "one sentence"}
- No other text, no markdown.`,
      prompt: `Question: ${question}

Key facts required:
${factsBlock}

Candidate answer: ${answer}`,
      maxOutputTokens: 256,
      temperature: 0.1,
      abortSignal: abort.signal,
      timeout: { totalMs: 45_000 },
    });

    // Parse the JSON out of the response
    const text = result.text.trim();
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start === -1 || end === -1) {
      return Response.json(
        { error: "Grader returned unexpected format: " + text.slice(0, 200) },
        { status: 502 }
      );
    }
    const parsed = JSON.parse(text.slice(start, end + 1));
    if (typeof parsed.pass !== "boolean" || typeof parsed.reason !== "string") {
      return Response.json(
        { error: "Grader response missing required fields" },
        { status: 502 }
      );
    }

    return Response.json({ pass: parsed.pass, reason: parsed.reason });
  } catch (err) {
    const msg = (err as Error).message ?? "Unknown error";
    if (msg.includes("aborted") || msg.includes("timeout")) {
      return Response.json(
        { error: "Grader timed out (45 s limit)" },
        { status: 504 }
      );
    }
    return Response.json({ error: msg }, { status: 502 });
  } finally {
    clearTimeout(timer);
  }
}
