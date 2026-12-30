// HTML to plain text, and HTML entity decoding. Plain .mjs so node:test can import it directly.
const NAMED = {
  apos: "'", quot: '"', amp: "&", lt: "<", gt: ">", nbsp: " ",
  ndash: "–", mdash: "—", hellip: "…",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  zwnj: "\u200c", zwj: "\u200d",
};
/** The text for one entity body (the part between "&" and ";"), or null when unknown or invalid. */
export function decodeEntityBody(/** @type {string} */ body) {
  let cp;
  if (/^#x[0-9a-f]+$/i.test(body)) cp = parseInt(body.slice(2), 16);
  else if (/^#\d+$/.test(body)) cp = parseInt(body.slice(1), 10);
  else return Object.prototype.hasOwnProperty.call(NAMED, body) ? NAMED[body] : null;
  // Invalid code points (zero, surrogates, beyond U+10FFFF) stay as written.
  if (!Number.isInteger(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return null;
  return String.fromCodePoint(cp);
}
export const ENTITY_RE = /&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi;
/** Decodes entities in ONE pass, so "&amp;lt;" becomes "&lt;" and not "<". Unknown or invalid entities stay unchanged. */
export function decodeEntities(/** @type {string} */ text) {
  return text.replace(ENTITY_RE, (m, body) => decodeEntityBody(body) ?? m);
}
// Class tokens that mark an element as code line numbers (not code).
const LINE_NUMBER_CLASS = /^(?:code-line-numbers?|line-?numbers?|linenos?|linenumbers?|ln-nr|hljs-ln-numbers?)$/i;
/** Removes elements (with their content) whose class has a line-number token. Nested same-name tags are balanced. */
export function removeLineNumberElements(/** @type {string} */ html) {
  const open = /<([a-z][a-z0-9]*)\b[^>]*?\sclass\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi;
  let out = "";
  let last = 0;
  let m;
  while ((m = open.exec(html))) {
    const classes = (m[2] ?? m[3] ?? "").split(/\s+/);
    if (!classes.some((c) => LINE_NUMBER_CLASS.test(c))) continue;
    if (m[0].endsWith("/>")) continue;
    const tag = m[1];
    const tagRe = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
    tagRe.lastIndex = open.lastIndex;
    let depth = 1;
    let t;
    let end = -1;
    while ((t = tagRe.exec(html))) {
      depth += t[1] ? -1 : t[0].endsWith("/>") ? 0 : 1;
      if (depth === 0) {
        end = tagRe.lastIndex;
        break;
      }
    }
    if (end < 0) continue; // no matching close tag: leave it alone
    out += html.slice(last, m.index);
    last = end;
    open.lastIndex = end;
  }
  return out + html.slice(last);
}
/** Cuts a final <script or <style that was never closed (the download stopped inside it). */
export function dropUnfinishedScript(/** @type {string} */ html) {
  const re = /<(script|style)\b/gi;
  let start = -1;
  let tag = "";
  let m;
  while ((m = re.exec(html))) {
    start = m.index;
    tag = m[1];
  }
  if (start < 0) return html;
  const closed = new RegExp(`</${tag}\\s*>`, "i").test(html.slice(start));
  return closed ? html : html.slice(0, start);
}
/**
 * HTML to text: drops scripts, styles and code line-number elements, removes the tags, then decodes
 * entities in one pass (so an encoded &lt;command&gt; stays literal text).
 * @param {string} raw
 * @param {{ truncated?: boolean }} [opts] truncated: the download stopped early, so an unfinished trailing script/style is removed
 */
export function stripHtml(raw, opts = {}) {
  const html = opts.truncated ? dropUnfinishedScript(raw) : raw;
  return decodeEntities(
    removeLineNumberElements(html)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s{2,}/g, " ")
    .trim();
}
