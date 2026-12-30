export type ExportKind = "skill" | "llms" | "report";
export interface ExportQuestion {
  question: string;
  type: string;
  before?: { pass?: boolean; reason?: string };
  after?: { pass?: boolean; reason?: string };
  /** True when the lesson repeats a key fact of this question. */
  overlap?: boolean;
  /** Verified docs quotes for the key facts. Benchmark data: report.json only. */
  evidence?: { fact: string; quote: string }[];
  noEvidence?: boolean;
}
export interface ExportReport {
  docsUrl: string;
  /** Curated model key (for example "haiku-4-5"). */
  agentModel?: string;
  /** Provider and model ID of a bring-your-own-key run. Never the key. */
  byok?: { provider: string; modelId: string };
  scores: {
    before: number;
    after: number;
    total: number;
    cleanBefore?: number;
    cleanAfter?: number;
    cleanTotal?: number;
  };
  runCost?: { costUsd: number | null; inputTokens: number; outputTokens: number };
  /** Hidden questions only. */
  questions: ExportQuestion[];
  lesson: string;
}
export function slugFromUrl(docsUrl: string): string;
export function projectSlug(docsUrl: string): string;
export function buildExportFilename(docsUrl: string, kind: ExportKind): string;
export function buildSkillMd(report: ExportReport): string;
export function buildLlmsTxt(report: ExportReport): string;
export function buildReportJson(report: ExportReport): string;
