// Domain matching for the url-guard domain lock. Plain .mjs so node:test can import it directly.

const bare = (host) => host.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");

/** True if `candidate` is `baseDomain` (www. and apex count as the same host) or a subdomain of it. */
export function isSameDomain(candidate, baseDomain) {
  const c = bare(candidate);
  const b = bare(baseDomain);
  if (!c || !b) return false;
  return c === b || c.endsWith("." + b);
}
