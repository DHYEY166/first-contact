// Leak check, shared by the UI (app/page.tsx) and scripts/lesson-eval.mjs.
// Plain ESM with JSDoc types so Node can run it directly and TypeScript can import it.

/** @typedef {{ fact: string, coverage: number, review: boolean, leaked: boolean, verbatim: boolean, trigramOverlap: number, sharedPhrases: string[], lessonLine: string | null }} LeakResult */

const words = (/** @type {string} */ s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9./_-]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

function ngrams(/** @type {string[]} */ tokens, /** @type {number} */ n) {
  const out = new Set();
  for (let i = 0; i + n <= tokens.length; i++) out.add(tokens.slice(i, i + n).join(" "));
  return out;
}

const STOP = new Set("a an and are as at be by can do does for from has have how if in is it of on or that the this to use was what when which will with you your".split(" "));
const contentWords = (/** @type {string} */ s) => [...new Set(words(s).filter((w) => !STOP.has(w)))];

/**
 * The lesson line that best matches a fact: most shared n-grams, then most shared content words.
 * Returns null when no line shares anything.
 * @param {string} lesson
 * @param {string} fact
 * @returns {string | null}
 */
export function matchingLine(lesson, fact) {
  const ft = words(fact);
  const n = ft.length >= 5 ? 3 : 2;
  const fg = ngrams(ft, n);
  const cw = contentWords(fact);
  let best = null;
  let bestScore = 0;
  for (const line of lesson.split("\n")) {
    const lt = words(line);
    if (!lt.length) continue;
    const lg = ngrams(lt, n);
    const lw = new Set(lt);
    const score = 10 * [...fg].filter((g) => lg.has(g)).length + cw.filter((w) => lw.has(w)).length;
    if (score > bestScore) {
      bestScore = score;
      best = line.trim();
    }
  }
  return best;
}

const SHORT_WORD_MAX = 8;
/** A single plain word of at most 8 letters, such as "message" or "to": too common to mean a leak by itself. */
const isShortCommonWord = (/** @type {string[]} */ ft) => ft.length === 1 && /^[a-z]+$/.test(ft[0]) && ft[0].length <= SHORT_WORD_MAX;
/** True when the lesson uses the word as a distinct code token (`word`, "word", 'word') or as a whole line by itself. */
function distinctToken(/** @type {string} */ lesson, /** @type {string} */ word) {
  const w = word.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (new RegExp("([`\"'])\\s*" + w + "\\s*\\1", "i").test(lesson)) return true;
  return lesson.split("\n").some((l) => l.trim().replace(/^[-*+\d.)\s]+/, "").replace(/[\s.,;:!?]+$/, "").toLowerCase() === word.toLowerCase());
}
/**
 * Flags a hidden key fact when the lesson contains it verbatim (after lower-casing and
 * collapsing punctuation/whitespace) or near-verbatim: at least half of the fact's word
 * trigrams (bigrams for facts under 5 words) appear in the lesson, or the fact's words
 * appear in order in a lesson window no longer than 1.3x the fact.
 *
 * @param {string} lesson
 * @param {string[]} hiddenFacts
 * @returns {LeakResult[]}
 */
export function leakCheck(lesson, hiddenFacts) {
  const lt = words(lesson);
  const lessonText = " " + lt.join(" ") + " ";
  return hiddenFacts.map((fact) => {
    const ft = words(fact);
    // A single short common word ("message", "to") appears in almost any lesson. It counts as a leak
    // only as a distinct code token or an exact standalone phrase.
    const shortWord = isShortCommonWord(ft);
    const distinct = shortWord && distinctToken(lesson, ft[0]);
    const verbatim = lessonText.includes(" " + ft.join(" ") + " ") && (!shortWord || distinct);
    const n = ft.length >= 5 ? 3 : 2;
    const fg = ngrams(ft, n);
    const lg = ngrams(lt, n);
    const shared = [...fg].filter((g) => lg.has(g));
    const overlap = fg.size ? shared.length / fg.size : 0;
    // window: shortest lesson span containing the fact's words in order (greedy, per start)
    let window = Infinity;
    for (let s = 0; s < lt.length; s++) {
      if (lt[s] !== ft[0]) continue;
      let k = 0;
      let e = s;
      for (; e < lt.length && k < ft.length; e++) if (lt[e] === ft[k]) k++;
      if (k === ft.length) window = Math.min(window, e - s);
    }
    const inOrder = window <= Math.ceil(ft.length * 1.3) && (!shortWord || distinct);
    // Looser signal, reported for human review but not a failure: share of the fact's
    // content words (stop words removed) that appear anywhere in the lesson.
    const cw = contentWords(fact);
    const lessonWords = new Set(lt);
    const coverage = cw.length ? cw.filter((w) => lessonWords.has(w)).length / cw.length : 0;
    const flagged = shortWord ? distinct : verbatim || overlap >= 0.5 || inOrder;
    return {
      fact,
      coverage: Number(coverage.toFixed(2)),
      review: coverage >= 0.7,
      leaked: flagged,
      verbatim,
      trigramOverlap: Number(overlap.toFixed(2)),
      sharedPhrases: /** @type {string[]} */ (shared).slice(0, 5),
      lessonLine: flagged ? matchingLine(lesson, fact) : null,
    };
  });
}
