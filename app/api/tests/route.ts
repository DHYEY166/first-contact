import { z } from "zod";
import { fetchDocsSafe } from "@/lib/url-guard";
import { readPayload } from "@/lib/payload";
import { generateStructured, logBadOutput } from "@/lib/structured";
import { UsageMeter } from "@/lib/bedrock";
import { byokFatalResponse, resolveLlm, type Llm } from "@/lib/llm";
import { buildUsage } from "@/lib/usage";
import { consumeHostedRunOrReject } from "@/lib/quota-server";
import { GENERATE_SYSTEM, VERIFY_SYSTEM, verifyPrompt } from "@/lib/prompts.mjs";
import { applySupport, dropUnaskedFacts, supportedFactNumbers } from "@/lib/key-facts.mjs";
import { verifyEvidence } from "@/lib/evidence.mjs";
import type { Question, QuestionType } from "@/types";

export const maxDuration = 60;

const QUESTION_TYPES: QuestionType[] = ["setup", "everyday", "config", "errors", "limits", "trap"];
const PER_TYPE = 2;
const MAX_TRIES = 3;
// Top-up tries ask for SPARE candidates per missing question. Asked for exactly one, the model tends to
// return the same duplicate or misaligned item every time, so a single gap failed the whole set.
const SPARE = 3;
const TOPUP_WINDOW_MS = 40_000; // top-up tries end within this long after the first try
const MODEL_TIMEOUT_MS = 45_000;
const ROUTE_BUDGET_MS = 55_000; // all fetch + Bedrock work must finish inside this
const MIN_TRY_MS = 8_000; // do not start a try with less time than this left

// ── Schemas ────────────────────────────────────────────────────────────────────

const RawQuestionSchema = z.object({
  type: z.enum(["setup", "everyday", "config", "errors", "limits", "trap"]),
  question: z.string().describe("The question text"),
  evidence: z
    .array(z.object({ fact: z.string().describe("The key fact text, copied exactly"), quote: z.string().describe("A verbatim passage from the documentation that supports the fact") }))
    .optional()
    .describe("One verbatim documentation quote per key fact"),
  keyFacts: z.array(z.string()).describe("1 to 4 short facts a correct answer must include, each one directly asked for by the question"),
});
const GenerateSchema = z.object({ questions: z.array(RawQuestionSchema) });
const VerifySchema = z.object({
  results: z.array(
    z.object({
      i: z.number().int().describe("The item number"),
      aligned: z.boolean(),
      evidenceSupport: z
        .array(z.object({ fact: z.number().int().describe("The key fact's number"), supported: z.boolean() }))
        .optional()
        .describe("For each key fact that has a quote: whether the quote states or directly supports the fact"),
      unaskedFacts: z.array(z.number().int()).optional().describe("Numbers of key facts the question does not ask for"),
      why: z.string().describe("Short reason"),
    })
  ),
});

type RawQuestion = z.infer<typeof RawQuestionSchema> & {
  /** Quotes that are real docs text and that the verifier says support their fact. Set in keepAligned. */
  verified?: { fact: string; quote: string }[];
};

// ── Helpers ────────────────────────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

const timeLeft = (deadline: number) => deadline - Date.now();
const callTimeout = (deadline: number) => Math.min(MODEL_TIMEOUT_MS, timeLeft(deadline) - 1_000);

/** Trims text, and returns null when the item breaks the content rules (1 to 4 non-empty facts). */
function cleanQuestion(q: RawQuestion): RawQuestion | null {
  const question = q.question.trim();
  const keyFacts = q.keyFacts.map((f) => f.trim()).filter(Boolean);
  if (!question || keyFacts.length < 1 || keyFacts.length > 4) return null;
  return { type: q.type, question, keyFacts, evidence: q.evidence };
}


/**
 * Returns the candidates whose key facts fit their question. Misaligned ones are logged and dropped.
 * The same model call also judges the evidence: each quote is first checked against the docs text on the server,
 * then the verifier says whether it supports its fact. Unsupported quotes are logged and dropped (never sent to the client).
 */
async function keepAligned(llm: Llm, meter: UsageMeter, deadline: number, candidates: RawQuestion[], docText: string): Promise<RawQuestion[]> {
  for (const q of candidates) {
    const checked = verifyEvidence(docText, q.keyFacts, q.evidence);
    for (const r of checked.rejected) logBadOutput("tests.evidence", r.reason, r.quote, { fact: r.fact });
    q.verified = checked.evidence;
  }
  const { results } = await generateStructured({
    label: "tests.verify",
    schema: VerifySchema,
    system: VERIFY_SYSTEM,
    prompt: verifyPrompt(candidates.map((q) => ({ question: q.question, keyFacts: q.keyFacts, evidence: q.verified }))),
    maxOutputTokens: 2500, // room for a support verdict per key fact
    temperature: llm.temperature(0),
    timeoutMs: callTimeout(deadline),
    meter,
    model: llm.model,
  });
  const verdict = new Map(results.map((r) => [r.i, r]));
  return candidates.filter((q, i) => {
    const r = verdict.get(i);
    if (r?.aligned) {
      // Facts the question does not ask for are dropped. A question left with none is dropped too.
      const kept = dropUnaskedFacts(q.keyFacts, r.unaskedFacts);
      if (kept.length < q.keyFacts.length) {
        logBadOutput("tests.unasked-facts", `dropped ${q.keyFacts.length - kept.length} unasked fact(s)`, JSON.stringify(q));
      }
      if (kept.length === 0) return false;
      // Quotes the verifier did not mark as supporting their fact are dropped. The question stays (noEvidence if none are left).
      const support = applySupport(q.keyFacts, q.verified ?? [], supportedFactNumbers(r.evidenceSupport));
      for (const x of support.rejected) logBadOutput("tests.evidence", x.reason, x.quote, { fact: x.fact });
      const keptKeys = new Set(kept.map(norm));
      q.verified = support.evidence.filter((e) => keptKeys.has(norm(e.fact)));
      q.keyFacts = kept;
      return true;
    }
    logBadOutput("tests.misaligned", r?.why ?? "no verdict returned for this item", JSON.stringify(q));
    return false;
  });
}

// ── Balanced split ─────────────────────────────────────────────────────────────

/** Each type has exactly 2 questions; a coin flip decides which is lesson and which is hidden. */
function splitIntoHalves(raw: RawQuestion[]): Question[] {
  const result: Question[] = [];
  for (const type of QUESTION_TYPES) {
    const pair = raw.filter((q) => q.type === type);
    const [first, second]: ("lesson" | "hidden")[] =
      Math.random() < 0.5 ? ["lesson", "hidden"] : ["hidden", "lesson"];
    [first, second].forEach((half, k) => {
      // Only quotes that are real docs text and that the verifier says support their fact. None left = noEvidence.
      const evidence = pair[k].verified ?? [];
      const noEvidence = evidence.length === 0;
      result.push({
        id: `q${result.length}`,
        type,
        question: pair[k].question,
        keyFacts: pair[k].keyFacts,
        evidence,
        ...(noEvidence ? { noEvidence: true } : {}),
        half,
      });
    });
  }
  return result;
}

// ── Generation ─────────────────────────────────────────────────────────────────


/** Builds a full set of 6 types x 2 questions. Later tries ask only for what is still missing. */
async function buildQuestionSet(llm: Llm, meter: UsageMeter, deadline: number, docText: string): Promise<RawQuestion[]> {
  const accepted: RawQuestion[] = [];
  const seenFacts = new Set<string>();
  const seenQuestions = new Set<string>();
  const rejected: string[] = [];
  let lastError = "";
  const missing = () =>
    Object.fromEntries(
      QUESTION_TYPES.map((t) => [t, PER_TYPE - accepted.filter((q) => q.type === t).length])
    ) as Record<QuestionType, number>;
  const missingTotal = () => Object.values(missing()).reduce((a, b) => a + b, 0);

  let topUpDeadline = deadline;
  for (let attempt = 1; attempt <= MAX_TRIES && missingTotal() > 0; attempt++) {
    if (attempt === 2) topUpDeadline = Math.min(deadline, Date.now() + TOPUP_WINDOW_MS);
    const tryDeadline = topUpDeadline;
    if (timeLeft(tryDeadline) < MIN_TRY_MS) {
      lastError = lastError || "out of time budget";
      break;
    }
    const need = missing();
    const ask = attempt === 1 ? 1 : SPARE; // candidates requested per missing question
    try {
      const request = QUESTION_TYPES.filter((t) => need[t] > 0)
        .map((t) => `- ${t}: ${need[t] * ask}`)
        .join("\n");
      const have = accepted.length
        ? `\n\nAlready accepted (do not repeat these topics):\n${accepted.map((q) => `- [${q.type}] ${q.question}`).join("\n")}`
        : "";
      const avoid = rejected.length
        ? `\n\nRejected earlier, so write different questions with facts that fit:\n${rejected.slice(-6).map((r) => `- ${r}`).join("\n")}`
        : "";
      const out = await generateStructured({
        label: `tests.generate#${attempt}`,
        schema: GenerateSchema,
        system: GENERATE_SYSTEM,
        prompt: `Questions to write:\n${request}${have}${avoid}\n\nDocumentation text:\n\n${docText}`,
        maxOutputTokens: 5500, // room for one short quote per key fact
        temperature: llm.temperature(0.3),
        timeoutMs: callTimeout(tryDeadline),
        meter,
        model: llm.model,
      });

      // Take only what is needed per type (plus spares on top-ups), and drop malformed or duplicated items.
      const room = Object.fromEntries(QUESTION_TYPES.map((t) => [t, need[t] * ask])) as Record<QuestionType, number>;
      const batchQuestions = new Set<string>();
      const batchFacts = new Set<string>();
      const fresh: RawQuestion[] = [];
      for (const raw of out.questions) {
        const q = cleanQuestion(raw);
        if (!q) {
          logBadOutput(`tests.generate#${attempt}`, "question breaks the content rules", JSON.stringify(raw));
          continue;
        }
        if (room[q.type] <= 0) continue;
        if (
          seenQuestions.has(norm(q.question)) ||
          batchQuestions.has(norm(q.question)) ||
          q.keyFacts.some((f) => seenFacts.has(norm(f)) || batchFacts.has(norm(f)))
        ) {
          logBadOutput(`tests.generate#${attempt}`, "duplicate question or key fact", JSON.stringify(q));
          continue;
        }
        if (new Set(q.keyFacts.map(norm)).size !== q.keyFacts.length) continue;
        room[q.type]--;
        batchQuestions.add(norm(q.question));
        q.keyFacts.forEach((f) => batchFacts.add(norm(f)));
        fresh.push(q);
      }
      if (fresh.length === 0) {
        lastError = "the model returned no usable questions";
        continue;
      }

      const stillNeed = { ...need };
      for (const q of await keepAligned(llm, meter, tryDeadline, fresh, docText)) {
        if (stillNeed[q.type] <= 0) continue; // a spare that is not needed
        stillNeed[q.type]--;
        accepted.push(q);
        seenQuestions.add(norm(q.question));
        q.keyFacts.forEach((f) => seenFacts.add(norm(f)));
      }
      for (const q of fresh) {
        if (!accepted.includes(q) && stillNeed[q.type] > 0) rejected.push(`[${q.type}] ${q.question} (facts: ${q.keyFacts.join("; ")})`);
      }
    } catch (err) {
      if (byokFatalResponse(err)) throw err; // a rejected key or unknown model will not work on a retry
      lastError = (err as Error).message;
      console.error(JSON.stringify({ tag: "tests-try-failed", attempt, error: lastError.slice(0, 500) }));
    }
  }

  if (missingTotal() > 0) {
    const gaps = QUESTION_TYPES.filter((t) => missing()[t] > 0)
      .map((t) => `${t} x${missing()[t]}`)
      .join(", ");
    throw new Error(
      `Could not build a full set of 12 questions (still missing: ${gaps})${lastError ? `. Last problem: ${lastError}` : ""}`
    );
  }
  return accepted;
}

// ── Route handler ──────────────────────────────────────────────────────────────

export async function POST(request: Request): Promise<Response> {
  const deadline = Date.now() + ROUTE_BUDGET_MS;

  const parsed = await readPayload(request);
  if (!parsed.ok) return parsed.response;
  const resolved = resolveLlm(request);
  if (!resolved.ok) return resolved.response;
  const { llm } = resolved;
  const url = parsed.data.url;
  if (typeof url !== "string" || !url.trim()) {
    return Response.json({ error: "Missing url" }, { status: 400 });
  }
  // A hosted run costs one unit of the day's quota. BYOK runs pay their own way and skip it.
  if (!llm.byok) {
    const rejected = await consumeHostedRunOrReject(request);
    if (rejected) return rejected;
  }

  const meter = new UsageMeter();
  let text: string;
  let domain: string;
  try {
    ({ text, domain } = await fetchDocsSafe(url.trim()));
  } catch (err) {
    return Response.json({ error: `Failed to fetch docs: ${(err as Error).message}` }, { status: 400 });
  }

  try {
    const questions = splitIntoHalves(await buildQuestionSet(llm, meter, deadline, text));
    return Response.json({ questions, domain, usage: buildUsage("haiku-4-5", meter, llm) });
  } catch (err) {
    const rejected = byokFatalResponse(err);
    if (rejected) return rejected;
    return Response.json(
      { error: (err as Error).message },
      { status: 502 }
    );
  }
}
