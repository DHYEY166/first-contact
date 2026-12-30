// Evidence for key facts: verbatim documentation quotes, checked on the server, then given to the grader.
// Plain .mjs so node:test can import it directly.
import { decodeEntityBody } from "./html-text.mjs";
export const MAX_QUOTE_CHARS = 600; // per quote
export const MIN_QUOTE_CHARS = 8; // shorter than this proves nothing
export const MAX_EVIDENCE_CHARS = 4_000; // total sent to the grader
export const MAX_EVIDENCE_ITEMS = 12;
/** Lower-cases and collapses all whitespace, so line breaks and case do not matter when matching a quote. */
export const normalizeText = (/** @type {string} */ s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const ENTITY_AT = /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/iy;
const ZERO_WIDTH = new Set(["\u200b", "\u200c", "\u200d", "\u2060", "\ufeff"]);
const CURLY = { "\u2018": "'", "\u2019": "'", "\u201a": "'", "\u201b": "'", "\u201c": '"', "\u201d": '"', "\u201e": '"', "\u2013": "-", "\u2014": "-" };
const CLOSE_PUNCT = new Set([".", ",", ";", ":", "!", "?", ")", "]"]);
const OPEN_BRACKET = new Set(["(", "["]);
/**
 * Normalizes text for the quote search and remembers where each normalized character came from.
 * Steps: decode entities; curly quotes to straight, en/em dashes to hyphens; drop zero-width characters;
 * lower-case; collapse whitespace; drop whitespace right before . , ; : ! ? ) ] and right after ( [.
 * @param {string} text
 * norm and spans are indexed the same way: spans[i] is the original range (UTF-16 indexes into `text`) of the
 * UTF-16 code unit norm[i]. A character outside the BMP (an emoji) takes two units in norm, so it gets two spans.
 * @returns {{ norm: string, spans: { start: number, end: number }[] }}
 */
export function buildTextIndex(text) {
  /** @type {{ ch: string, start: number, end: number }[]} */
  const toks = [];
  for (let i = 0; i < text.length; ) {
    let piece = String.fromCodePoint(text.codePointAt(i));
    let end = i + piece.length;
    if (piece === "&") {
      ENTITY_AT.lastIndex = i;
      const m = ENTITY_AT.exec(text);
      const decoded = m ? decodeEntityBody(m[1]) : null;
      if (m && decoded !== null) {
        piece = decoded;
        end = i + m[0].length;
      }
    }
    for (const c of piece) {
      if (ZERO_WIDTH.has(c)) continue;
      const ch = /\s/.test(c) ? " " : (CURLY[c] ?? c);
      for (const low of ch.toLowerCase()) toks.push({ ch: low, start: i, end });
    }
    i = end;
  }
  // Collapse whitespace runs, then remove the spaces next to brackets and closing punctuation.
  const out = [];
  for (const t of toks) {
    if (t.ch === " " && out.length && out[out.length - 1].ch === " ") out[out.length - 1].end = t.end;
    else out.push({ ...t });
  }
  const kept = out.filter((t, i) => {
    if (t.ch !== " ") return true;
    if (i === 0 || i === out.length - 1) return false;
    return !(CLOSE_PUNCT.has(out[i + 1].ch) || OPEN_BRACKET.has(out[i - 1].ch));
  });
  const spans = [];
  for (const t of kept) for (let u = 0; u < t.ch.length; u++) spans.push({ start: t.start, end: t.end });
  return { norm: kept.map((t) => t.ch).join(""), spans };
}
/** The normalized form used to compare a quote with the docs text. Applied to both sides. */
export const normalizeQuote = (/** @type {string} */ s) => buildTextIndex(String(s ?? "")).norm;
/**
 * Finds a quote in the docs text and returns the original slice of docText that matched it.
 * Safety check: the slice is normalized again and must equal the normalized quote (or, when the 600-character cut
 * shortened the slice, be an exact start of it). A slice that fails is never returned.
 * @param {string} docText
 * @param {string} quote already cut to MAX_QUOTE_CHARS
 * @param {{ norm: string, spans: { start: number, end: number }[] }} index buildTextIndex(docText)
 * @returns {{ ok: true, quote: string } | { ok: false, reason: string }}
 */
export function locateQuote(docText, quote, index) {
  const q = normalizeQuote(quote);
  if (q.length < MIN_QUOTE_CHARS) return { ok: false, reason: "too short" };
  const at = index.norm.indexOf(q);
  if (at < 0) return { ok: false, reason: "not found in the docs text" };
  // Map the normalized range back to the original text: the stored quote is verbatim docs text.
  const from = index.spans[at]?.start;
  const to = index.spans[at + q.length - 1]?.end;
  if (from === undefined || to === undefined || to < from) return { ok: false, reason: "offset mismatch" };
  const whole = String(docText).slice(from, to);
  const slice = whole.slice(0, MAX_QUOTE_CHARS).trim();
  const back = normalizeQuote(slice);
  const cutShort = whole.length > MAX_QUOTE_CHARS;
  const same = back === q || (cutShort && back.length >= MIN_QUOTE_CHARS && q.startsWith(back));
  return same ? { ok: true, quote: slice } : { ok: false, reason: "offset mismatch" };
}
/**
 * Keeps one verified quote per key fact. A quote counts only when its normalized form (normalizeQuote)
 * appears in the normalized docs text. The stored quote is the original contiguous slice of docText, so it
 * stays verbatim (at most MAX_QUOTE_CHARS), and is re-checked against the normalized quote before it is kept.
 * Quotes over the cap are cut first. No ellipsis splitting, no fuzzy matching.
 * Returns the dropped quotes too, with the reason, for server-side logging only.
 * @param {string} docText the fetched docs text
 * @param {string[]} keyFacts the question's final key facts
 * @param {{ fact?: unknown, quote?: unknown }[] | undefined} candidates the model's quotes, each naming its fact
 * @param {{ norm: string, spans: { start: number, end: number }[] }} [docIndex] buildTextIndex(docText); only tests pass it
 * @returns {{ evidence: { fact: string, quote: string }[], noEvidence: boolean, rejected: { reason: string, fact: string, quote: string }[] }}
 */
export function verifyEvidence(docText, keyFacts, candidates, docIndex) {
  const index = docIndex ?? buildTextIndex(String(docText ?? ""));
  const evidence = [];
  const rejected = [];
  const factKeys = new Set(keyFacts.map(normalizeText));
  const list = Array.isArray(candidates) ? candidates : [];
  for (const c of list) {
    const fact = typeof c?.fact === "string" ? c.fact : "";
    if (!factKeys.has(normalizeText(fact))) {
      rejected.push({ reason: "fact did not match a key fact", fact, quote: typeof c?.quote === "string" ? c.quote : "" });
    }
  }
  for (const fact of keyFacts) {
    const key = normalizeText(fact);
    const mine = list.filter((c) => typeof c?.fact === "string" && typeof c?.quote === "string" && normalizeText(c.fact) === key);
    if (mine.length === 0) {
      rejected.push({ reason: "no candidate for the fact", fact, quote: "" });
      continue;
    }
    for (const c of mine) {
      const cut = String(c.quote).trim().slice(0, MAX_QUOTE_CHARS).trim();
      const found = locateQuote(String(docText ?? ""), cut, index);
      if (!found.ok) {
        rejected.push({ reason: found.reason, fact, quote: cut });
        continue;
      }
      evidence.push({ fact, quote: found.quote });
      break;
    }
  }
  return { evidence, noEvidence: evidence.length === 0, rejected };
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
