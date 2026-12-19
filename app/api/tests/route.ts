import { z } from "zod";
import { fetchDocsSafe } from "@/lib/url-guard";
import { readPayload } from "@/lib/payload";
import { generateStructured, logBadOutput } from "@/lib/structured";
import { UsageMeter } from "@/lib/bedrock";
import { byokFatalResponse, resolveLlm, type Llm } from "@/lib/llm";
import { buildUsage } from "@/lib/usage";
import { consumeHostedRunOrReject } from "@/lib/quota-server";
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
  keyFacts: z.array(z.string()).describe("2 to 4 short facts a correct answer must include"),
});
const GenerateSchema = z.object({ questions: z.array(RawQuestionSchema) });
const VerifySchema = z.object({
  results: z.array(
    z.object({
      i: z.number().int().describe("The item number"),
      aligned: z.boolean(),
      why: z.string().describe("Short reason"),
    })
  ),
});

type RawQuestion = z.infer<typeof RawQuestionSchema>;

// ── Helpers ────────────────────────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

const timeLeft = (deadline: number) => deadline - Date.now();
const callTimeout = (deadline: number) => Math.min(MODEL_TIMEOUT_MS, timeLeft(deadline) - 1_000);

/** Trims text, and returns null when the item breaks the content rules (2 to 4 non-empty facts). */
function cleanQuestion(q: RawQuestion): RawQuestion | null {
  const question = q.question.trim();
  const keyFacts = q.keyFacts.map((f) => f.trim()).filter(Boolean);
  if (!question || keyFacts.length < 2 || keyFacts.length > 4) return null;
  return { type: q.type, question, keyFacts };
}

const VERIFY_SYSTEM = `You check that test questions are paired with the right answer facts.
You get numbered items, each with a question and key facts. For every item, decide whether the key facts are
facts a correct answer to THAT question would contain. Mark an item not aligned only when a fact clearly belongs to a
different question or is unrelated to what the question asks.
Judge ONLY that. Do not judge wording, style, redundancy between facts, or whether the facts are complete.
Return one result per item, using the item's number.`;

/** Returns the candidates whose key facts fit their question. Misaligned ones are logged and dropped. */
async function keepAligned(llm: Llm, meter: UsageMeter, deadline: number, candidates: RawQuestion[]): Promise<RawQuestion[]> {
  const items = candidates
    .map((q, i) => `#${i}\nQuestion: ${q.question}\nKey facts:\n${q.keyFacts.map((f) => `- ${f}`).join("\n")}`)
    .join("\n\n");
  const { results } = await generateStructured({
    label: "tests.verify",
    schema: VerifySchema,
    system: VERIFY_SYSTEM,
    prompt: items,
    maxOutputTokens: 1500,
    temperature: llm.temperature(0),
    timeoutMs: callTimeout(deadline),
    meter,
    model: llm.model,
  });
  const verdict = new Map(results.map((r) => [r.i, r]));
  return candidates.filter((q, i) => {
    const r = verdict.get(i);
    if (r?.aligned) return true;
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
      result.push({
        id: `q${result.length}`,
        type,
        question: pair[k].question,
        keyFacts: pair[k].keyFacts,
        half,
      });
    });
  }
  return result;
}

// ── Generation ─────────────────────────────────────────────────────────────────

const GENERATE_SYSTEM = `You are a documentation analyst. Generate test questions from the documentation text provided.
You are told how many questions of each type to write. The 6 types:
  - setup: getting started or installation steps
  - everyday: typical day-to-day usage
  - config: configuration options or tuning
  - errors: common errors and how to fix them
  - limits: quotas, limits, or constraints
  - trap: subtle gotchas or non-obvious behaviour
Rules:
- Write exactly the number of questions requested for each type, no others.
- Each question comes with its own keyFacts: 2 to 4 short strings, stated in the documentation, that a correct answer to THIS question must include.
  Every key fact must directly answer the question next to it. Never reuse or repeat a fact under a different question.
- Questions of the same type must ask about different things, and must differ from any already-accepted questions you are shown.
- Questions must be answerable from the documentation text.`;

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
        maxOutputTokens: 3500,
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
      for (const q of await keepAligned(llm, meter, tryDeadline, fresh)) {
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
