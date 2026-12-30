export const MAX_QUOTE_CHARS: number;
export const MIN_QUOTE_CHARS: number;
export const MAX_EVIDENCE_CHARS: number;
export const MAX_EVIDENCE_ITEMS: number;
export interface EvidenceItem {
  fact: string;
  quote: string;
}
export function normalizeText(s: string): string;
export function normalizeQuote(s: string): string;
export interface TextIndex {
  norm: string;
  spans: { start: number; end: number }[];
}
export function buildTextIndex(text: string): TextIndex;
export function locateQuote(docText: string, quote: string, index: TextIndex): { ok: true; quote: string } | { ok: false; reason: string };
export interface RejectedQuote {
  reason: string;
  fact: string;
  quote: string;
}
export function verifyEvidence(
  docText: string,
  keyFacts: string[],
  candidates: { fact?: unknown; quote?: unknown }[] | undefined,
  docIndex?: TextIndex
): { evidence: EvidenceItem[]; noEvidence: boolean; rejected: RejectedQuote[] };
export function capEvidence(raw: unknown): string[];
