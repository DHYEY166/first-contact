import { generateText } from "ai";
import { model } from "@/lib/bedrock";
import { fetchDocsSafe } from "@/lib/url-guard";
import { readPayload } from "@/lib/payload";
import type { Question, QuestionType } from "@/types";

export const maxDuration = 60;

const QUESTION_TYPES: QuestionType[] = ["setup", "everyday", "config", "errors", "limits", "trap"];
const BEDROCK_TIMEOUT_MS = 45_000;
const ROUTE_BUDGET_MS = 55_000; // all fetch + Bedrock work must finish inside this

interface RawQuestion {
  type: QuestionType;
  question: string;
  keyFacts: string[];
}

// ── Bedrock call ───────────────────────────────────────────────────────────────

/** One Bedrock call, capped at 45s and at whatever is left of the route budget. */
async function callBedrock(
  deadline: number,
  system: string,
  prompt: string,
  maxOutputTokens: number
): Promise<string> {
  const ms = Math.min(BEDROCK_TIMEOUT_MS, deadline - Date.now() - 1_000);
  if (ms < 3_000) throw new Error("Out of time budget before calling the model");
  const result = await generateText({
    model,
    instructions: system,
    prompt,
    maxOutputTokens,
    temperature: 0.3,
    abortSignal: AbortSignal.timeout(ms),
    timeout: { totalMs: ms },
  });
  return result.text;
}

function extractJson(text: string, open: "[" | "{", close: "]" | "}"): unknown {
  const start = text.indexOf(open);
  const end = text.lastIndexOf(close);
  if (start === -1 || end <= start) throw new Error(`No JSON ${open}${close} in model response`);
  return JSON.parse(text.slice(start, end + 1));
}

// ── Validation ─────────────────────────────────────────────────────────────────

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

function validateQuestions(raw: unknown): RawQuestion[] {
  if (!Array.isArray(raw) || raw.length !== 12) {
    throw new Error(`Expected 12 questions, got ${Array.isArray(raw) ? raw.length : "a non-array"}`);
  }
  const counts = new Map<string, number>();
  const seenFacts = new Map<string, number>();
  raw.forEach((q, i) => {
    const o = q as Partial<RawQuestion> | null;
    if (
      !o ||
      typeof o !== "object" ||
      !QUESTION_TYPES.includes(o.type as QuestionType) ||
      typeof o.question !== "string" ||
      !o.question.trim() ||
      !Array.isArray(o.keyFacts) ||
      o.keyFacts.length < 2 ||
      o.keyFacts.length > 4 ||
      o.keyFacts.some((f) => typeof f !== "string" || !f.trim())
    ) {
      throw new Error(`Question ${i} has the wrong shape`);
    }
    counts.set(o.type!, (counts.get(o.type!) ?? 0) + 1);
    for (const f of o.keyFacts) {
      const key = norm(f);
      if (seenFacts.has(key) && seenFacts.get(key) !== i) {
        throw new Error(`Key fact "${f}" appears under questions ${seenFacts.get(key)} and ${i}`);
      }
      seenFacts.set(key, i);
    }
  });
  for (const t of QUESTION_TYPES) {
    if (counts.get(t) !== 2) throw new Error(`Expected exactly 2 "${t}" questions, got ${counts.get(t) ?? 0}`);
  }
  return raw as RawQuestion[];
}

const VERIFY_SYSTEM = `You check that test questions are paired with the right answer facts.
You get numbered items, each with a question and key facts. For every item, decide whether ALL of its key facts are
facts a correct answer to THAT question would contain. Mark it not aligned if any fact belongs to a different
question or is unrelated to what the question asks.
Judge ONLY that. Do not judge wording, style, redundancy between facts, or whether the facts are complete.
Reply with ONLY a JSON array, one object per item: [{"i":0,"aligned":true,"why":"short reason"}, ...]`;

async function checkAlignment(deadline: number, qs: RawQuestion[]): Promise<void> {
  const items = qs
    .map((q, i) => `#${i}\nQuestion: ${q.question}\nKey facts:\n${q.keyFacts.map((f) => `- ${f}`).join("\n")}`)
    .join("\n\n");
  const out = extractJson(await callBedrock(deadline, VERIFY_SYSTEM, items, 1500), "[", "]");
  if (!Array.isArray(out) || out.length !== qs.length) throw new Error("Alignment check returned the wrong shape");
  const bad: string[] = [];
  const seen = new Set<number>();
  for (const r of out as { i?: unknown; aligned?: unknown; why?: unknown }[]) {
    if (typeof r?.i !== "number" || typeof r.aligned !== "boolean" || seen.has(r.i) || r.i < 0 || r.i >= qs.length) {
      throw new Error("Alignment check returned the wrong shape");
    }
    seen.add(r.i);
    if (!r.aligned) bad.push(`#${r.i} (${String(r.why ?? "mismatch")})`);
  }
  if (bad.length) throw new Error(`Key facts do not match their question: ${bad.join("; ")}`);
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

const GENERATE_SYSTEM = `You are a documentation analyst. Generate exactly 12 test questions from the documentation text provided.
Return ONLY a JSON array. No prose, no markdown fences.

Rules:
- Exactly 2 questions per type. The 6 types: setup, everyday, config, errors, limits, trap.
  - setup: getting started or installation steps
  - everyday: typical day-to-day usage
  - config: configuration options or tuning
  - errors: common errors and how to fix them
  - limits: quotas, limits, or constraints
  - trap: subtle gotchas or non-obvious behaviour
- Each item is ONE object holding the question and its own key facts together:
  {"type": "...", "question": "...", "keyFacts": ["...", "..."]}
- keyFacts: 2 to 4 short strings, stated in the documentation, that a correct answer to THIS question must include.
  Every key fact must directly answer the question next to it. Never reuse or repeat a fact under a different question.
- The 2 questions of one type must ask about different things.
- Questions must be answerable from the documentation text.`;

async function generateQuestions(deadline: number, docText: string): Promise<Question[]> {
  let feedback = "";
  let lastError = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const prompt = `Documentation text:\n\n${docText}${
        feedback ? `\n\nYour previous attempt was rejected: ${feedback}\nFix that problem.` : ""
      }`;
      const text = await callBedrock(deadline, GENERATE_SYSTEM, prompt, 3000);
      const raw = validateQuestions(extractJson(text, "[", "]"));
      await checkAlignment(deadline, raw);
      return splitIntoHalves(raw);
    } catch (err) {
      lastError = (err as Error).message;
      feedback = lastError;
    }
  }
  throw new Error(lastError);
}

// ── Route handler ──────────────────────────────────────────────────────────────

export async function POST(request: Request): Promise<Response> {
  const deadline = Date.now() + ROUTE_BUDGET_MS;

  const parsed = await readPayload(request);
  if (!parsed.ok) return parsed.response;
  const url = parsed.data.url;
  if (typeof url !== "string" || !url.trim()) {
    return Response.json({ error: "Missing url" }, { status: 400 });
  }

  let text: string;
  let domain: string;
  try {
    ({ text, domain } = await fetchDocsSafe(url.trim()));
  } catch (err) {
    return Response.json({ error: `Failed to fetch docs: ${(err as Error).message}` }, { status: 400 });
  }

  try {
    const questions = await generateQuestions(deadline, text);
    return Response.json({ questions, domain });
  } catch (err) {
    return Response.json(
      { error: `Could not generate valid questions after 2 attempts: ${(err as Error).message}` },
      { status: 502 }
    );
  }
}
