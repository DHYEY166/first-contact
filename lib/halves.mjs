// Assigns lesson / hidden halves to the 12 questions. Plain .mjs so node:test can import it directly.
// A type normally has 2 questions: a coin flip decides which is lesson and which is hidden. After a backfill a type
// can have 0, 1 or 3. A third question follows its type's pair; a type with 1 (or the third of a type with 3) is a
// leftover. Leftovers go to the side that has fewer questions, so the set keeps 6 lesson and 6 hidden.
/**
 * @template T
 * @param {T[]} questions each with a `type`
 * @param {string[]} typeOrder the output order of the types
 * @param {() => number} [rand] returns a number in [0, 1)
 * @returns {{ item: T, half: "lesson" | "hidden" }[]} grouped by type, in typeOrder
 */
export function assignHalves(questions, typeOrder, rand = Math.random) {
  /** @type {Map<string, { item: T, half: "lesson" | "hidden" | null }[]>} */
  const byType = new Map();
  let lesson = 0;
  let hidden = 0;
  for (const type of typeOrder) {
    const list = questions.filter((q) => /** @type {any} */ (q).type === type).map((item) => ({ item, half: /** @type {any} */ (null) }));
    if (list.length >= 2) {
      const [first, second] = rand() < 0.5 ? ["lesson", "hidden"] : ["hidden", "lesson"];
      list[0].half = first;
      list[1].half = second;
      lesson++;
      hidden++;
    }
    byType.set(type, list);
  }
  for (const type of typeOrder) {
    for (const entry of byType.get(type) ?? []) {
      if (entry.half) continue;
      const half = lesson < hidden ? "lesson" : hidden < lesson ? "hidden" : rand() < 0.5 ? "lesson" : "hidden";
      entry.half = half;
      if (half === "lesson") lesson++;
      else hidden++;
    }
  }
  return typeOrder.flatMap((t) => (byType.get(t) ?? []).map((e) => ({ item: e.item, half: e.half })));
}
