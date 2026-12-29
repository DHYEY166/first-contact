// Applies the alignment verifier's verdict to a question's key facts.
/**
 * Drops the facts the verifier marked as not asked for. `unasked` holds 1-based fact numbers.
 * Returns the kept facts (possibly empty: the caller then drops the question).
 * @param {string[]} keyFacts
 * @param {unknown} unasked
 * @returns {string[]}
 */
export function dropUnaskedFacts(keyFacts, unasked) {
  const drop = new Set(Array.isArray(unasked) ? unasked.filter((n) => Number.isInteger(n)) : []);
  return keyFacts.filter((_, i) => !drop.has(i + 1));
}
