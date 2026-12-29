// Decides whether the "home" start mode should start at the pasted URL itself.
// Plain .mjs so node:test can import it directly.
const FILE_EXT = /\.(md|markdown|mdx|txt|rst)$/i;
const RAW_HOSTS = new Set(["raw.githubusercontent.com", "gist.githubusercontent.com"]);
/**
 * True for raw GitHub file hosts and for URLs that point to a single text file (.md, .txt, ...).
 * Such a URL has no docs home to climb to, so the agent starts at the URL itself.
 * @param {string} urlStr
 */
export function startsAtPastedUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    return RAW_HOSTS.has(u.hostname.toLowerCase()) || FILE_EXT.test(u.pathname);
  } catch {
    return false;
  }
}
