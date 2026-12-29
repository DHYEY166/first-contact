// URL rules for a drafted lesson. Plain .mjs so node:test can import it directly.
// A URL in a lesson is fine when it is a listed link, a loopback or private address
// (local dev URLs such as http://127.0.0.1:54323), or text that appears in the fetched docs.
const URL_RE = /https?:\/\/[^\s)<>"']+/g;
const cleanUrl = (/** @type {string} */ u) => u.replace(/[.,;:!?\]}]+$/, "");
/** True for localhost, loopback, unspecified, private and link-local hosts (IPv4 and IPv6). */
export function isLocalHost(/** @type {string} */ hostname) {
  const h = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (h === "localhost" || h.endsWith(".localhost") || h === "0.0.0.0" || h === "::" || h === "::1") return true;
  if (/^fe[89ab][0-9a-f]:/.test(h) || /^f[cd][0-9a-f]{2}:/.test(h)) return true; // fe80::/10, fc00::/7
  const m = /^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(h);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 127 || a === 10 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254);
}
export function isLocalUrl(/** @type {string} */ u) {
  try {
    return isLocalHost(new URL(u).hostname);
  } catch {
    return false;
  }
}
/**
 * URLs in the lesson that are not allowed.
 * @param {string} lesson
 * @param {Set<string>} allowedUrls listed links and the page URL
 * @param {string} docText fetched docs text: a URL written there is allowed
 * @returns {string[]}
 */
export function unknownUrls(lesson, allowedUrls, docText = "") {
  const out = [];
  for (const raw of lesson.match(URL_RE) ?? []) {
    const u = cleanUrl(raw);
    const bare = u.replace(/\/$/, "");
    if (allowedUrls.has(u) || allowedUrls.has(bare) || allowedUrls.has(bare + "/")) continue;
    if (isLocalUrl(u) || docText.includes(u) || docText.includes(bare)) continue;
    if (!out.includes(u)) out.push(u);
  }
  return out;
}
/** Removes the given URLs from the lesson. A line left with nothing but list marks and punctuation is dropped. */
export function stripUrls(/** @type {string} */ lesson, /** @type {string[]} */ urls) {
  if (!urls.length) return lesson;
  const set = new Set(urls);
  return lesson
    .split("\n")
    .map((line) => {
      let changed = false;
      const next = line.replace(URL_RE, (raw) => {
        if (!set.has(cleanUrl(raw))) return raw;
        changed = true;
        return raw.slice(cleanUrl(raw).length); // keep trailing punctuation
      });
      return changed && !/[\p{L}\p{N}]/u.test(next) ? null : changed ? next.replace(/\s+([.,;:])/g, "$1").replace(/[ \t]+$/, "").replace(/\(\s*\)/g, "").trimEnd() : next;
    })
    .filter((l) => l !== null)
    .join("\n")
    .trim();
}
