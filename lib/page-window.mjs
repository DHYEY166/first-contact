// Splits a long page into parts so the answer agent can read past the first PAGE_CHARS characters.
/**
 * @param {string} text full page text
 * @param {number} offset start character (clamped to 0..length)
 * @param {number} size part length
 * @returns {{ text: string, start: number, end: number, total: number, nextOffset: number | null }}
 */
export function pageWindow(text, offset, size) {
  const total = text.length;
  const start = Math.min(Math.max(Math.floor(offset) || 0, 0), total);
  const end = Math.min(start + size, total);
  return { text: text.slice(start, end), start, end, total, nextOffset: end < total ? end : null };
}
/** One-line note appended to a part that is not the whole page. Empty string for a complete page. */
export function partNote(w) {
  if (w.start === 0 && w.nextOffset === null) return "";
  const more =
    w.nextOffset === null
      ? "This is the end of the page."
      : `The page continues. To read the next part, call fetch_page with the same url and offset=${w.nextOffset} (it counts as one fetch).`;
  return `[Characters ${w.start}-${w.end} of ${w.total}. ${more}]`;
}
