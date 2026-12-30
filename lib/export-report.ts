// Adapters from the app's run shapes to the plain report the export builders take.
import type { ExportReport } from "@/lib/exports.mjs";
import type { LeakResult } from "@/lib/leak-check.mjs";
import type { Question } from "@/types";
import { questionResults, readReportMeta, type QResult, type ReportMeta, type RunData, type SavedRun } from "@/lib/saved-run";

function assemble(args: {
  docsUrl: string;
  questions: Question[];
  before: Record<string, QResult>;
  after: Record<string, QResult>;
  overlap: { questionId: string; results: LeakResult[] }[];
  lesson: string;
  meta: ReportMeta;
}): ExportReport {
  const hidden = args.questions.filter((q) => q.half === "hidden");
  const overlaps = (id: string) => (args.overlap.find((l) => l.questionId === id)?.results ?? []).some((r) => r.leaked);
  const pick = (r?: QResult) => ({ pass: r?.pass, reason: r?.reason });
  const clean = hidden.filter((q) => !overlaps(q.id));
  const count = (w: Record<string, QResult>, list: Question[]) => list.filter((q) => w[q.id]?.pass).length;
  return {
    docsUrl: args.docsUrl,
    agentModel: args.meta.agentModel,
    byok: args.meta.byok ? { provider: args.meta.byok.provider, modelId: args.meta.byok.modelId } : undefined,
    scores: {
      before: count(args.before, hidden),
      after: count(args.after, hidden),
      total: hidden.length,
      cleanBefore: count(args.before, clean),
      cleanAfter: count(args.after, clean),
      cleanTotal: clean.length,
    },
    runCost: args.meta.runCost,
    questions: hidden.map((q) => ({
      question: q.question,
      type: q.type,
      before: pick(args.before[q.id]),
      after: pick(args.after[q.id]),
      overlap: overlaps(q.id),
      evidence: q.evidence,
      noEvidence: q.noEvidence,
    })),
    lesson: args.lesson,
  };
}

export function exportReportFromSaved(run: SavedRun): ExportReport {
  return assemble({
    docsUrl: run.docs_url,
    questions: run.questions,
    before: questionResults(run.before_results ?? {}),
    after: run.after_results,
    overlap: run.overlap,
    lesson: run.lesson,
    meta: readReportMeta(run.before_results),
  });
}

/** Returns null until the live run has questions and a lesson. */
export function exportReportFromRun(d: RunData): ExportReport | null {
  if (!d.questions || d.lesson === undefined) return null;
  return assemble({
    docsUrl: d.url,
    questions: d.questions,
    before: d.before,
    after: d.after,
    overlap: d.leak ?? [],
    lesson: d.lesson,
    meta: { agentModel: d.agentModel, byok: d.byok, runCost: d.runCost },
  });
}
