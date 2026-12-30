export function dropUnaskedFacts(keyFacts: string[], unasked: unknown): string[];
export function supportedFactNumbers(raw: unknown): Set<number>;
export function applySupport(
  keyFacts: string[],
  evidence: { fact: string; quote: string }[],
  supported: Set<number>
): { evidence: { fact: string; quote: string }[]; noEvidence: boolean; rejected: { reason: string; fact: string; quote: string }[] };
