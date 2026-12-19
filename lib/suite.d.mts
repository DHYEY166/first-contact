export const MIN_SUITE_URLS: number;
export const MAX_SUITE_URLS: number;
/** One URL of a suite, joined with its saved run when it succeeded. */
export interface SuiteItem {
  url: string;
  runId?: string | null;
  status: "ok" | "error";
  error?: string | null;
  lesson?: string;
  cleanBefore?: number;
  cleanAfter?: number;
  cleanTotal?: number;
  allBefore?: number;
  allAfter?: number;
  allTotal?: number;
  overlapCount?: number;
  costUsd?: number | null;
}
export interface SuiteSummary {
  succeededCount: number;
  failedCount: number;
  cleanBefore: number;
  cleanAfter: number;
  cleanTotal: number;
  allBefore: number;
  allAfter: number;
  allTotal: number;
  totalCostUsd: number | null;
}
export interface SuiteMeta {
  name: string;
  agentModel?: string | null;
  createdAt?: string;
  items: SuiteItem[];
}
export type SuiteExportKind = "skill" | "llms" | "report";
export function parseSuiteUrls(rawText: string): { urls: string[]; error: string | null };
export function computeSuiteSummary(items: SuiteItem[]): SuiteSummary;
export function buildCombinedSkillMd(suite: SuiteMeta): string;
export function buildCombinedLlmsTxt(suite: SuiteMeta): string;
export function buildCombinedSuiteJson(
  suite: { id?: string; name: string; agentModel?: string | null; createdAt?: string },
  items: SuiteItem[]
): Record<string, unknown>;
export function buildSuiteFilename(name: string, kind: SuiteExportKind): string;
