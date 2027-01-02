/**
 * url-guard.ts — server-side only.
 *
 * Validates that a URL is safe to fetch (no SSRF), fetches it while following
 * redirects manually so every hop is re-checked, strips HTML to plain text,
 * and caps the result.
 *
 * Blocked ranges (checked per hop, on literal IPs and on DNS results):
 *   IPv4 loopback      127.0.0.0/8
 *   IPv4 private       10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16
 *   IPv4 link-local    169.254.0.0/16  (cloud metadata)
 *   IPv4 unspecified   0.0.0.0
 *   IPv6 loopback      ::1, unspecified ::
 *   IPv6 unique-local  fc00::/7
 *   IPv6 link-local    fe80::/10
 *   IPv4-mapped IPv6   ::ffff:a.b.c.d (checked as the embedded IPv4)
 */

import dns from "dns/promises";
import { isSameDomain } from "./domain-match.mjs";
import { pageWindow, type PageWindow } from "./page-window.mjs";
import { stripHtml } from "./html-text.mjs";
import { startsAtPastedUrl } from "./start-url.mjs";

const DOCS_CHARS = 30_000; // docs text sent to the question generator
const PAGE_CHARS = 20_000; // text returned per fetch; the agent reads later parts with an offset
const MAX_LINKS = 40; // same-domain links returned with each agent page
const RAW_MAX_BYTES = 500_000; // download cap before stripping
const FETCH_TIMEOUT_MS = 8_000; // per fetch call, shared by all redirect hops, covers headers AND body
const MAX_REDIRECTS = 10;

// ── IP-range helpers ──────────────────────────────────────────────────────────

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, octet) => (acc << 8) | parseInt(octet, 10), 0) >>> 0;
}

function isPrivateIPv4(ip: string): boolean {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) return false;
  const n = ipv4ToInt(ip);
  if (n === 0) return true; // 0.0.0.0
  if (n >>> 24 === 127) return true; // 127.0.0.0/8
  if (n >>> 24 === 10) return true; // 10.0.0.0/8
  if (n >>> 20 === (172 << 4) + 1) return true; // 172.16.0.0/12
  if (n >>> 16 === ((192 << 8) | 168)) return true; // 192.168.0.0/16
  if (n >>> 16 === ((169 << 8) | 254)) return true; // 169.254.0.0/16
  return false;
}

/** Expands an IPv6 literal (with optional dotted IPv4 tail) to 8 16-bit groups, or null. */
function expandIPv6(addr: string): number[] | null {
  let a = addr;
  const dotted = a.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (dotted) {
    const o = dotted[1].split(".").map(Number);
    if (o.some((x) => x > 255)) return null;
    a = a.slice(0, -dotted[1].length) + ((o[0] << 8) | o[1]).toString(16) + ":" + ((o[2] << 8) | o[3]).toString(16);
  }
  const halves = a.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const fill = 8 - head.length - tail.length;
  if (halves.length === 1 ? head.length !== 8 : fill < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? fill : 0).fill("0"), ...tail];
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return nums.length === 8 && nums.every((n) => !Number.isNaN(n)) ? nums : null;
}

export function isPrivateIPv6(ip: string): boolean {
  const addr = ip.replace(/^\[|\]$/g, "").toLowerCase();
  const g = expandIPv6(addr);
  if (!g) return true; // not parseable as an address: refuse rather than guess
  if (g.slice(0, 7).every((n) => n === 0) && g[7] <= 1) return true; // :: and ::1
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10
  // Addresses that embed an IPv4 address: check the embedded address.
  const embeds =
    (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) || // ::ffff:a.b.c.d (mapped)
    g.slice(0, 6).every((n) => n === 0) || // ::a.b.c.d (compatible)
    (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((n) => n === 0)); // 64:ff9b::/96 (NAT64)
  if (embeds) {
    return isPrivateIPv4(`${g[6] >> 8}.${g[6] & 255}.${g[7] >> 8}.${g[7] & 255}`);
  }
  return false;
}

async function assertSafeHost(hostname: string): Promise<void> {
  const bare = hostname.replace(/^\[|\]$/g, "");
  if (bare.toLowerCase() === "localhost" || bare.toLowerCase().endsWith(".localhost")) {
    throw new Error("Blocked: localhost");
  }
  if (isPrivateIPv4(bare)) {
    throw new Error(`Blocked: private/reserved IPv4 address ${bare}`);
  }
  if (bare.includes(":") && isPrivateIPv6(bare)) {
    throw new Error(`Blocked: private/reserved IPv6 address ${bare}`);
  }

  const v4 = await dns.resolve4(bare).catch(() => [] as string[]);
  const v6 = await dns.resolve6(bare).catch(() => [] as string[]);
  for (const ip of v4) {
    if (isPrivateIPv4(ip)) throw new Error(`Blocked: ${bare} resolves to private IPv4 ${ip}`);
  }
  for (const ip of v6) {
    if (isPrivateIPv6(ip)) throw new Error(`Blocked: ${bare} resolves to private IPv6 ${ip}`);
  }
}

// ── URL helpers ───────────────────────────────────────────────────────────────

export function validateScheme(url: URL): void {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Only http/https URLs are allowed (got ${url.protocol})`);
  }
}

// Same host or a subdomain of it; www.<domain> and <domain> count as the same host.
export { isSameDomain };

// ── Core fetch ────────────────────────────────────────────────────────────────

/** Reads a response body up to maxBytes, honouring the abort signal. */
async function readCapped(resp: Response, maxBytes: number): Promise<{ text: string; truncated: boolean }> {
  if (!resp.body) return { text: "", truncated: false };
  const reader = resp.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    total += value.byteLength;
  }
  // At the cap: the download is cut short only if the stream has more to give.
  let truncated = false;
  if (total >= maxBytes) truncated = !(await reader.read().then((r) => r.done).catch(() => true));
  await reader.cancel().catch(() => {});
  return { text: Buffer.concat(chunks).subarray(0, maxBytes).toString("utf8"), truncated };
}

/**
 * Fetches `urlStr`, following up to MAX_REDIRECTS hops manually. Every hop is
 * SSRF-checked, and if `domainLock` is set every hop must stay on that domain.
 * One 8s AbortSignal covers the whole call (all hops and reading the body).
 */
async function fetchRaw(
  urlStr: string,
  domainLock: string | null,
  abortSignal?: AbortSignal
): Promise<{ body: string; finalUrl: string; truncated: boolean }> {
  let current = urlStr;
  // The caller's signal (a route-wide deadline) is combined with the 8 s fetch timeout.
  const signal = abortSignal ? AbortSignal.any([AbortSignal.timeout(FETCH_TIMEOUT_MS), abortSignal]) : AbortSignal.timeout(FETCH_TIMEOUT_MS);

  for (let hops = 0; hops <= MAX_REDIRECTS; hops++) {
    let url: URL;
    try {
      url = new URL(current);
    } catch {
      throw new Error(`Invalid URL: ${current}`);
    }
    validateScheme(url);

    if (domainLock && !isSameDomain(url.hostname, domainLock)) {
      throw new Error(`Left allowed domain. Expected ${domainLock}, got ${url.hostname}`);
    }
    await assertSafeHost(url.hostname);

    let resp: Response;
    try {
      resp = await fetch(current, {
        redirect: "manual",
        signal,
        headers: { "User-Agent": "first-contact-bot/1.0" },
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get("location");
        await resp.body?.cancel().catch(() => {});
        if (!location) throw new Error("Redirect with no Location header");
        current = new URL(location, current).toString();
        continue;
      }
      if (!resp.ok) {
        await resp.body?.cancel().catch(() => {});
        throw new Error(`HTTP ${resp.status} from ${url.hostname}`);
      }
      const { text: body, truncated } = await readCapped(resp, RAW_MAX_BYTES);
      return { body, finalUrl: current, truncated };
    } catch (err) {
      if ((err as Error).name === "TimeoutError" || signal.aborted) {
        throw new Error(`Timed out fetching ${url.hostname} (${FETCH_TIMEOUT_MS / 1000}s)`);
      }
      throw err;
    }
  }

  throw new Error(`Too many redirects (>${MAX_REDIRECTS})`);
}

// ── HTML processing: see lib/html-text.mjs (stripHtml) ────────────────────────


/** Same-domain http(s) links from the raw HTML, absolute, deduped, no fragments. */
function extractLinks(
  raw: string,
  baseUrl: string,
  domainLock: string,
  maxLinks = MAX_LINKS
): string[] {
  const seen = new Set<string>();
  const re = /<a\s[^>]*?href\s*=\s*["']([^"'#][^"']*)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) && seen.size < maxLinks) {
    try {
      const u = new URL(m[1].replace(/&amp;/g, "&"), baseUrl);
      if (u.protocol !== "http:" && u.protocol !== "https:") continue;
      if (!isSameDomain(u.hostname, domainLock)) continue;
      u.hash = "";
      seen.add(u.toString());
    } catch {
      // ignore malformed hrefs
    }
  }
  return [...seen];
}

// ── Public API ────────────────────────────────────────────────────────────────

/** Validates, fetches and strips a docs URL. Returns text (≤30k chars) and host. */
export async function fetchDocsSafe(
  urlStr: string,
  abortSignal?: AbortSignal
): Promise<{ text: string; domain: string }> {
  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    throw new Error("Invalid URL");
  }
  validateScheme(url);

  const { body, truncated } = await fetchRaw(urlStr, null, abortSignal);
  return { text: stripHtml(body, { truncated }).slice(0, DOCS_CHARS), domain: url.hostname };
}

/**
 * Domain-locked fetch for the answer agent. Returns one part of the page text (≤20k chars,
 * starting at `offset`), the part's position in the page, up to 40 same-domain links
 * (first part only) and the URL after any HTTP redirects.
 */
export async function fetchPageForAgent(
  urlStr: string,
  domainLock: string,
  offset = 0
): Promise<{ text: string; links: string[]; finalUrl: string; part: PageWindow }> {
  let url: URL;
  try {
    url = new URL(urlStr);
  } catch {
    throw new Error("Invalid URL");
  }
  validateScheme(url);
  if (!isSameDomain(url.hostname, domainLock)) {
    throw new Error(`fetch_page is restricted to ${domainLock} (got ${url.hostname})`);
  }

  const { body, finalUrl, truncated } = await fetchRaw(urlStr, domainLock);
  const part = pageWindow(stripHtml(body, { truncated }), offset, PAGE_CHARS);
  return {
    text: part.text,
    links: part.start === 0 ? extractLinks(body, finalUrl, domainLock) : [],
    finalUrl,
    part,
  };
}

// ── Docs home resolution ──────────────────────────────────────────────────────

const dirOf = (pathname: string) => pathname.replace(/[^/]*$/, "");
const isIndexLike = (pathname: string) =>
  /^(|index|welcome|home|overview)(\.html?)?$/i.test(pathname.split("/").pop() ?? "");

/**
 * Picks the starting page for startMode "home". Looks at the pasted page's own
 * links for index-style pages (index, welcome, home, overview, or a directory)
 * whose directory is an ancestor of the pasted page, and takes the topmost one
 * that is not the site root. Falls back to the site root if none is found or the
 * pasted page cannot be fetched. Stays on the pasted URL's domain. Returns the pasted URL itself for
 * raw.githubusercontent.com, gist.githubusercontent.com and single-file URLs.
 */
export async function resolveDocsHome(urlStr: string): Promise<string> {
  const url = new URL(urlStr);
  validateScheme(url);
  // Raw file hosts and single-file URLs (.md, .txt) have no docs home above them: start at the file.
  if (startsAtPastedUrl(urlStr)) return url.toString();
  const root = `${url.origin}/`;
  try {
    const { body, finalUrl } = await fetchRaw(urlStr, url.hostname);
    const final = new URL(finalUrl);
    const pageDir = dirOf(final.pathname);
    const candidates = extractLinks(body, finalUrl, url.hostname, 500)
      .map((l) => new URL(l))
      .filter((u) => {
        const dir = dirOf(u.pathname);
        return (
          u.hostname === final.hostname && dir !== "/" && isIndexLike(u.pathname) && pageDir.startsWith(dir)
        );
      })
      .sort((a, b) => dirOf(a.pathname).length - dirOf(b.pathname).length || a.pathname.length - b.pathname.length);
    if (!candidates[0]) return root;
    candidates[0].search = "";
    return candidates[0].toString();
  } catch {
    return root;
  }
}
