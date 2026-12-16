export type StartMode = "page" | "home";

export type QuestionType = "setup" | "everyday" | "config" | "errors" | "limits" | "trap";

export interface Question {
  id: string;
  type: QuestionType;
  question: string;
  keyFacts: string[]; // facts a correct answer must include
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
}

// Shape sent to POST /api/answer
export interface AnswerRequest {
  question: string;
  url: string; // the pasted docs URL: domain lock, and the starting page in "page" mode
  startMode?: StartMode; // default "page"
  lesson?: string; // optional notes from a teammate, capped at 2,000 characters
}

// Shape returned by POST /api/answer
export interface AnswerResponse {
  answer: string;
  pagesRead: string[];
  emptyPages: string[]; // fetched but empty (no text, no links); refunded, not counted
  fetches: number;
  startMode: StartMode;
  startUrl: string; // the page the agent was told to start from
}

// Shape sent to POST /api/grade
export interface GradeRequest {
  question: string;
  keyFacts: string[];
  answer: string;
}

// Shape returned by POST /api/grade
export interface GradeResponse {
  pass: boolean;
  reason: string;
}

// Shape sent to POST /api/lesson: the lesson-half questions only, never the hidden half
export interface LessonRequest {
  url: string;
  questions: { question: string; keyFacts: string[] }[];
}
// Shape returned by POST /api/lesson
export interface LessonResponse {
  lesson: string; // at most 1,500 characters
}
