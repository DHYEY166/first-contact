// Evidence for key facts: verbatim documentation quotes, checked on the server, then given to the grader.
// Plain .mjs so node:test can import it directly.
export const MAX_QUOTE_CHARS = 600; // per quote
export const MIN_QUOTE_CHARS = 8; // shorter than this proves nothing
export const MAX_EVIDENCE_CHARS = 4_000; // total sent to the grader
export const MAX_EVIDENCE_ITEMS = 12;
/** Lower-cases and collapses all whitespace, so line breaks and case do not matter when matching a quote. */
export const normalizeText = (/** @type {string} */ s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
/**
 * Keeps one verified quote per key fact. A quote counts only when it appears in the fetched docs text
 * (whitespace and case ignored). Quotes over MAX_QUOTE_CHARS are cut first (still a verbatim piece).
 * Quotes that are not found are dropped; a question with none left is marked noEvidence.
 * @param {string} docText the fetched docs text
 * @param {string[]} keyFacts the question's final key facts
 * @param {{ fact?: unknown, quote?: unknown }[] | undefined} candidates the model's quotes, each naming its fact
 * @returns {{ evidence: { fact: string, quote: string }[], noEvidence: boolean }}
 */
export function verifyEvidence(docText, keyFacts, candidates) {
  const haystack = normalizeText(docText);
  const evidence = [];
  for (const fact of keyFacts) {
    const key = normalizeText(fact);
    for (const c of candidates ?? []) {
      if (typeof c?.fact !== "string" || typeof c?.quote !== "string" || normalizeText(c.fact) !== key) continue;
      const quote = c.quote.trim().slice(0, MAX_QUOTE_CHARS).trim();
      const q = normalizeText(quote);
      if (q.length >= MIN_QUOTE_CHARS && haystack.includes(q)) {
        evidence.push({ fact, quote });
        break;
      }
    }
  }
  return { evidence, noEvidence: evidence.length === 0 };
}
/**
 * Cleans the evidence list a caller sends to the grader: strings only, trimmed, no empties,
 * at most MAX_EVIDENCE_ITEMS items and MAX_EVIDENCE_CHARS characters in total (the item that
 * crosses the limit is cut, later items are dropped).
 * @param {unknown} raw
 * @returns {string[]}
 */
export function capEvidence(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  let used = 0;
  for (const item of raw) {
    if (typeof item !== "string" || out.length >= MAX_EVIDENCE_ITEMS) continue;
    const t = item.trim();
    if (!t) continue;
    const room = MAX_EVIDENCE_CHARS - used;
    if (room <= 0) break;
    const piece = t.slice(0, room);
    out.push(piece);
    used += piece.length;
  }
  return out;
}
