export interface LeakResult {
  fact: string;
  coverage: number;
  review: boolean;
  leaked: boolean;
  verbatim: boolean;
  trigramOverlap: number;
  sharedPhrases: string[];
  /** The lesson line that best matches a flagged fact, else null. */
  lessonLine: string | null;
}

export function leakCheck(lesson: string, hiddenFacts: string[]): LeakResult[];

export function matchingLine(lesson: string, fact: string): string | null;
