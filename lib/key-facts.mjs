// Applies the verifier's verdicts to a question's key facts and their evidence quotes.
import { normalizeText } from "./evidence.mjs";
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

/**
 * Reads the verifier's support verdicts: the 1-based numbers of key facts whose quote it marked as supporting the fact.
 * Anything malformed, duplicated or not marked supported:true is ignored, so a missing verdict never counts as support.
 * @param {unknown} raw expected: [{ fact: number, supported: boolean }]
 * @returns {Set<number>}
 */
export function supportedFactNumbers(raw) {
  const out = new Set();
  if (!Array.isArray(raw)) return out;
  for (const v of raw) {
    if (v && typeof v === "object" && Number.isInteger(v.fact) && v.supported === true) out.add(v.fact);
  }
  return out;
}
/**
 * Keeps only the quotes whose key fact the verifier marked as supported. The others are returned with the
 * reason "not supported" for server-side logging. A question left with no quote is noEvidence.
 * @param {string[]} keyFacts the facts as they were numbered for the verifier
 * @param {{ fact: string, quote: string }[]} evidence verified quotes (real docs text)
 * @param {Set<number>} supported from supportedFactNumbers
 * @returns {{ evidence: { fact: string, quote: string }[], noEvidence: boolean, rejected: { reason: string, fact: string, quote: string }[] }}
 */
export function applySupport(keyFacts, evidence, supported) {
  const kept = [];
  const rejected = [];
  for (const e of evidence) {
    const at = keyFacts.findIndex((f) => normalizeText(f) === normalizeText(e.fact));
    if (at >= 0 && supported.has(at + 1)) kept.push(e);
    else rejected.push({ reason: "not supported", fact: e.fact, quote: e.quote });
  }
  return { evidence: kept, noEvidence: kept.length === 0, rejected };
}
