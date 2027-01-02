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
import { GenerateSchema, RawQuestionSchema, VerifySchema } from "@/lib/tests-schemas";
import { QUESTION_TYPES, buildQuestionSet, norm, type createDeadline } from "@/lib/question-set.mjs";
import { ROUTE_BUDGET_MS, handleTests } from "@/lib/tests-handler.mjs";
import { assignHalves } from "@/lib/halves.mjs";
import type { Question, QuestionType } from "@/types";

export const maxDuration = 60;

// Something in front of the route cuts requests at about 25 seconds, so everything (reading the body, the quota check,
// the docs fetch, the model calls) must end by 23 s. A timer started with the request aborts all work at that point.
// The first pass and every top-up run groups of question types at the same time. See lib/question-set.mjs.
// ── Schemas: see lib/tests-schemas.ts ──────────────────────────────────────────

type RawQuestion = z.infer<typeof RawQuestionSchema> & {
  /** Quotes that are real docs text and that the verifier says support their fact. Set in keepAligned. */
  verified?: { fact: string; quote: string }[];
};

// ── Helpers ────────────────────────────────────────────────────────────────────
/**
 * Returns the candidates whose key facts fit their question. Misaligned ones are logged and dropped.
 * The same model call also judges the evidence: each quote is first checked against the docs text on the server,
 * then the verifier says whether it supports its fact. Unsupported quotes are logged and dropped (never sent to the client).
 */
async function keepAligned(llm: Llm, meter: UsageMeter, timeoutMs: number, signal: AbortSignal, candidates: RawQuestion[], docText: string): Promise<RawQuestion[]> {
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
    timeoutMs,
    abortSignal: signal,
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
/**
 * Each type normally has 2 questions: a coin flip decides which is lesson and which is hidden. After a backfill a type can
 * have 0, 1 or 3 questions; see lib/halves.mjs. The set always has 6 lesson and 6 hidden questions, grouped by type.
 */
function splitIntoHalves(raw: RawQuestion[]): { questions: Question[]; idOf: Map<RawQuestion, string> } {
  const idOf = new Map<RawQuestion, string>();
  const questions = assignHalves(raw, QUESTION_TYPES).map(({ item, half }, n) => {
    idOf.set(item, `q${n}`);
    // Only quotes that are real docs text and that the verifier says support their fact. None left = noEvidence.
    const evidence = item.verified ?? [];
    return {
      id: `q${n}`,
      type: item.type as QuestionType,
      question: item.question,
      keyFacts: item.keyFacts,
      evidence,
      ...(evidence.length === 0 ? { noEvidence: true } : {}),
      half,
    };
  });
  return { questions, idOf };
}

// ── Generation ─────────────────────────────────────────────────────────────────
/** Builds the 12 questions. The model calls are supplied here; the flow and the time budget live in lib/question-set.mjs. */
function buildSet(llm: Llm, meter: UsageMeter, dl: ReturnType<typeof createDeadline>, docText: string) {
  return buildQuestionSet<RawQuestion>({
    deadline: dl.deadline,
    signal: dl.signal,
    abort: dl.abort,
    isFatal: (err) => Boolean(byokFatalResponse(err)),
    log: (label, reason, raw) => {
      if (label === "tests.try-failed" || label === "tests.group-failed") {
        console.error(JSON.stringify({ tag: "tests-try-failed", label, error: reason.slice(0, 500) }));
      } else {
        logBadOutput(label.startsWith("tests.") ? label : "tests.generate", reason, raw);
      }
    },
    // One generate call. The meter counts every call, also when two run at the same time.
    generate: async ({ label, request, accepted, rejected, timeoutMs, signal }) => {
      const asked = QUESTION_TYPES.filter((t) => request[t] > 0);
      const total = asked.reduce((n, t) => n + request[t], 0);
      const list = asked.map((t) => `- ${t}: ${request[t]}`).join("\n");
      const have = accepted.length
        ? `\n\nAlready accepted (do not repeat these topics):\n${accepted.map((q) => `- [${q.type}] ${q.question}`).join("\n")}`
        : "";
      const avoid = rejected.length
        ? `\n\nRejected earlier, so write different questions with facts that fit:\n${rejected.slice(-6).map((r) => `- ${r}`).join("\n")}`
        : "";
      const out = await generateStructured({
        label,
        schema: GenerateSchema,
        system: GENERATE_SYSTEM,
        prompt: `Questions to write:\n${list}${have}${avoid}\n\nDocumentation text:\n\n${docText}`,
        maxOutputTokens: Math.min(5500, 450 * total + 500), // room for one short quote per key fact
        temperature: llm.temperature(0.3),
        timeoutMs,
        abortSignal: signal,
        meter,
        model: llm.model,
      });
      return out.questions;
    },
    verify: (candidates, timeoutMs, signal) => keepAligned(llm, meter, timeoutMs, signal, candidates, docText),
  });
}
// ── Route handler ──────────────────────────────────────────────────────────────
// The request flow and its deadline live in lib/tests-handler.mjs; the real steps are supplied here.
export async function POST(request: Request): Promise<Response> {
  const meter = new UsageMeter();
  return handleTests({
    request,
    budgetMs: ROUTE_BUDGET_MS,
    deps: {
      readPayload,
      resolveLlm: (req) => resolveLlm(req),
      consumeQuota: (req, signal) => consumeHostedRunOrReject(req, signal),
      fetchDocs: (url, signal) => fetchDocsSafe(url, signal),
      build: async (llm, dl, text) => {
        const built = await buildSet(llm, meter, dl, text);
        const { questions, idOf } = splitIntoHalves(built.questions);
        // Name each backfilled slot and the question that filled it (ids exist only after the split).
        const backfill = built.backfill.map((b) => ({
          slotType: b.slotType as QuestionType,
          questionId: idOf.get(b.question)!,
          type: b.question.type as QuestionType,
          question: b.question.question,
        }));
        return { questions, backfill };
      },
      usage: (llm) => buildUsage("haiku-4-5", meter, llm),
      fatalResponse: byokFatalResponse,
    },
  });
}
