export const GENERATE_SYSTEM: string;
export const VERIFY_SYSTEM: string;
export const GRADE_SYSTEM: string;
export const GRADE_EVIDENCE_RULES: string;
export function gradeSystem(hasEvidence: boolean): string;
export function gradePrompt(a: { question: string; factsBlock: string; answer: string; evidence?: string[] }): string;
export function verifyPrompt(items: { question: string; keyFacts: string[]; evidence?: { fact: string; quote: string }[] }[]): string;
