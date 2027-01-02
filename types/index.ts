import type { ModelKey } from "@/lib/cost.mjs";
import type { ByokProvider } from "@/lib/byok.mjs";
export type { ModelKey };
// Real Bedrock token usage and exact cost of one API call, returned by every LLM route
export interface HostedUsage {
  modelKey: ModelKey;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  billing?: undefined;
}
// Real token usage of one BYOK call, billed by the provider to the caller's own key. costUsd is exact for a
// model in the BYOK pricing map and null for any other model (unpriced, shown as "Custom rate").
export interface ByokUsage {
  modelKey: string; // the model ID the caller chose
  provider: ByokProvider;
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
  billing: "byok";
}
export type Usage = HostedUsage | ByokUsage;
export type StartMode = "page" | "home";

export type QuestionType = "setup" | "everyday" | "config" | "errors" | "limits" | "trap";

export interface QuestionEvidence {
  fact: string;
  quote: string;
}
export interface Question {
  id: string;
  type: QuestionType;
  question: string;
  keyFacts: string[]; // facts a correct answer must include
  /** One verified verbatim docs quote per key fact (only quotes found in the fetched text). Used for grading and export, never for the lesson. */
  evidence?: QuestionEvidence[];
  /** True when no quote could be verified for this question. */
  noEvidence?: boolean;
  half: "lesson" | "hidden";
}

export interface AnswerResult {
  questionId: string;
  answer: string;
  pagesRead: string[];
}

export interface GradeResult {
  questionId: string;
  pass: boolean;
  reason: string;
}

// Shape returned by POST /api/tests
export interface TestsResponse {
  questions: Question[];
  domain: string;
  usage: Usage;
  /** Present only when the set was backfilled: each empty slot's type and the question that filled it. */
  backfill?: { slotType: QuestionType; questionId: string; type: QuestionType; question: string }[];
}

// Shape sent to POST /api/answer
export interface AnswerRequest {
  question: string;
  url: string; // the pasted docs URL: domain lock, and the starting page in "page" mode
  startMode?: StartMode; // default "page"
  lesson?: string; // optional notes from a teammate, capped at 2,000 characters
  modelKey?: ModelKey; // curated agent model, default "haiku-4-5"; unknown keys get HTTP 400
}

// Shape returned by POST /api/answer
export interface AnswerResponse {
  answer: string;
  pagesRead: string[];
  emptyPages: string[]; // fetched but empty (no text, no links); refunded, not counted
  fetches: number;
  startMode: StartMode;
  startUrl: string; // the page the agent was told to start from
  usage: Usage;
}

// Shape sent to POST /api/grade
export interface GradeRequest {
  question: string;
  keyFacts: string[];
  answer: string;
  /** Optional verbatim docs quotes (strings, about 4,000 characters in total). Judged against when present. */
  evidence?: string[];
}

// Shape returned by POST /api/grade
export interface GradeResponse {
  pass: boolean;
  reason: string;
  usage: Usage;
}

// Shape sent to POST /api/lesson: the lesson-half questions only, never the hidden half
export interface LessonRequest {
  url: string;
  questions: { question: string; keyFacts: string[] }[];
}
// Shape returned by POST /api/lesson
export interface LessonResponse {
  lesson: string; // at most 1,500 characters
  usage: Usage;
}
