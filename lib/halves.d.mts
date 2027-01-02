export function assignHalves<T extends { type: string }>(
  questions: T[],
  typeOrder: string[],
  rand?: () => number
): { item: T; half: "lesson" | "hidden" }[];
