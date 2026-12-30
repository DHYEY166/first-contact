// Pure builders for the 1-click report exports. No I/O, no React: safe in client and server code.
// Input is a plain "export report" (see exports.d.mts). Only whitelisted fields are ever copied out,
// so a stray secret on the input object cannot reach an export.


function parseUrl(docsUrl) {
  try {
    const u = new URL(String(docsUrl ?? "").trim());
    return u.protocol === "http:" || u.protocol === "https:" ? u : null;
  } catch {
    return null;
  }
}

/** Kebab-case slug from the docs URL (host + path). Always matches ^[a-z0-9]+(-[a-z0-9]+)*$ and is at most 48 chars. */
export function slugFromUrl(docsUrl) {
  const u = parseUrl(docsUrl);
  let path = u ? u.pathname : "";
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the raw path when it is not valid percent-encoding.
  }
  const raw = u ? `${u.hostname.replace(/^www\./i, "")} ${path}` : String(docsUrl ?? "");
  let slug = raw
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  if (!slug) slug = "docs";
  return slug;
}

const FILE_SUFFIX = { skill: "SKILL.md", llms: "llms.txt", report: "report.json" };

/** Safe download filename: `<slug>-SKILL.md`, `<slug>-llms.txt`, `<slug>-report.json`. */
export function buildExportFilename(docsUrl, kind) {
  const suffix = FILE_SUFFIX[kind];
  if (!suffix) throw new Error(`Unknown export kind: ${String(kind)}`);
  return `${slugFromUrl(docsUrl)}-${suffix}`;
}


function oneLine(s) {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}


const GENERIC_LABELS = new Set(["www", "docs", "doc", "documentation", "developer", "developers", "dev", "api", "help", "wiki", "learn", "guide", "guides", "latest", "stable"]);
// Path segments that never name a project: language, version and "docs" folders.
const GENERIC_SEGMENTS = new Set(["docs", "doc", "documentation", "en", "latest", "stable", "main", "master", "index", "guide", "guides", "reference", "home"]);
const isGenericSegment = (seg) => {
  const t = seg.toLowerCase().replace(/\.(html?|md|txt|rst)$/, "");
  return GENERIC_SEGMENTS.has(t) || /^v?\d+(\.\d+)*$/.test(t) || /^[a-z]{2}[-_][a-z]{2}$/.test(t);
};
const firstMeaningful = (segments) => segments.find((seg) => !isGenericSegment(seg)) ?? "";
// Hosts shared by many projects: the project is the subdomain, a path segment, or both.
//   "sub":  the label left of the suffix names the project (notifiers.readthedocs.io)
//   "path": the first meaningful path segment names it (docs.aws.amazon.com/amplify/...)
//   "repo": the second path segment is the repository (github.com/owner/repo)
//   "pages": the first meaningful path segment, else the subdomain (owner.github.io/repo)
const SHARED_HOSTS = [
  ["docs.aws.amazon.com", "path"],
  ["raw.githubusercontent.com", "repo"],
  ["gist.githubusercontent.com", "repo"],
  ["github.com", "repo"],
  ["gitlab.com", "repo"],
  ["github.io", "pages"],
  ["gitlab.io", "pages"],
  ["readthedocs.io", "sub"],
  ["readthedocs.org", "sub"],
  ["netlify.app", "sub"],
  ["vercel.app", "sub"],
  ["gitbook.io", "sub"],
];
const SECOND_LEVEL = new Set(["co", "com", "org", "net", "gov", "ac"]);
const kebab = (s) =>
  String(s ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
/**
 * Clean project slug for the skill name, for example "notifiers" for https://notifiers.readthedocs.io/.
 * Shared hosts (see SHARED_HOSTS) give the project from the subdomain or path. Other hosts give the
 * site name without generic labels (docs., www.) and the TLD. Falls back to "docs".
 */
export function projectSlug(docsUrl) {
  const u = parseUrl(docsUrl);
  if (!u) return kebab(docsUrl) || "docs";
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  const segments = u.pathname.split("/").filter(Boolean);
  let name = "";
  const shared = SHARED_HOSTS.find(([h]) => host === h || host.endsWith("." + h));
  if (shared) {
    const [suffix, mode] = shared;
    const sub = host === suffix ? "" : host.slice(0, -(suffix.length + 1)).split(".").pop();
    if (host.startsWith("gist.")) name = segments[segments.length - 1] ?? "";
    else if (mode === "repo") name = segments[1] ?? segments[0] ?? "";
    else if (mode === "path") name = firstMeaningful(segments);
    else if (mode === "pages") name = firstMeaningful(segments) || sub;
    else name = GENERIC_LABELS.has(sub) ? firstMeaningful(segments) || sub : sub;
  } else {
    const labels = host.split(".");
    while (labels.length > 2 && GENERIC_LABELS.has(labels[0])) labels.shift();
    const last = labels.length;
    // docs.stripe.com -> stripe; example.co.uk -> example
    if (last >= 3 && SECOND_LEVEL.has(labels[last - 2]) && labels[last - 1].length === 2) name = labels[last - 3];
    else name = last >= 2 ? labels[last - 2] : labels[0];
  }
  name = kebab(name.replace(/\.(md|txt|rst|html?)$/i, ""));
  return name || "docs";
}
/**
 * An Agent Skill: YAML frontmatter (name, description) and the lesson. No benchmark details:
 * model, scores and source of the run live only in report.json.
 */
export function buildSkillMd(report) {
  const project = projectSlug(report.docsUrl);
  const description = oneLine(
    `Load when an agent needs to use or write code against ${project} (docs: ${oneLine(report.docsUrl)}). ` +
      `Contains facts, gotchas and correct usage that models often get wrong without the docs.`,
  );
  const lesson = String(report.lesson ?? "").trim();
  return [
    "---",
    `name: ${projectSlug(report.docsUrl)}`,
    // JSON strings are valid YAML double-quoted scalars, so quotes, colons and unicode are all safe.
    `description: ${JSON.stringify(description)}`,
    "---",
    "",
    lesson,
    "",
  ].join("\n");
}

const URL_RE = /https?:\/\/[^\s<>"'`)\]}]+/gi;

function extractUrls(text) {
  const out = [];
  for (const m of String(text ?? "").matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?*_]+$/, "");
    if (parseUrl(url) && !out.includes(url)) out.push(url);
  }
  return out;
}

/** Core facts: the lesson's list items, or its sentences when it has no list. Headings and code are skipped. */
function extractFacts(lesson, max = 20) {
  const facts = [];
  const prose = [];
  let inCode = false;
  for (const line of String(lesson ?? "").split(/\r?\n/)) {
    const t = line.trim();
    if (t.startsWith("```")) {
      inCode = !inCode;
      continue;
    }
    if (inCode || !t || t.startsWith("#") || /^[-*_=]{3,}$/.test(t)) continue;
    const item = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(t);
    if (item) facts.push(oneLine(item[1].replace(/\*\*|__/g, "")));
    else prose.push(t);
  }
  if (facts.length === 0) {
    for (const s of prose.join(" ").split(/(?<=[.!?])\s+/)) if (oneLine(s)) facts.push(oneLine(s));
  }
  return facts.filter(Boolean).slice(0, max);
}

/** llms.txt per llmstxt.org: H1 title, blockquote summary, then H2 link and guidance sections. */
export function buildLlmsTxt(report) {
  const project = projectSlug(report.docsUrl);
  const docsUrl = oneLine(report.docsUrl);
  const links = [];
  if (parseUrl(docsUrl)) links.push(docsUrl);
  for (const u of extractUrls(report.lesson)) if (!links.includes(u)) links.push(u);
  const facts = extractFacts(report.lesson);
  const lines = [
    `# ${projectSlug(report.docsUrl)}`,
    "",
    `> Guidance for AI agents using ${project}, distilled from its documentation.`,
    "",
    "## Docs",
    "",
    ...links.map((u) => `- [${u}](${u})`),
    "",
    "## Guidance",
    "",
    ...facts.map((f) => `- ${f}`),
    "",
  ];
  return lines.join("\n");
}

const num = (n) => (typeof n === "number" && Number.isFinite(n) ? n : null);

function side(r) {
  return { pass: r && typeof r.pass === "boolean" ? r.pass : null, reason: r && typeof r.reason === "string" ? r.reason : "" };
}

/** Pretty-printed report JSON. Whitelists every field, so an API key can never be serialized. */
export function buildReportJson(report) {
  const s = report.scores ?? {};
  const c = report.runCost;
  const out = {
    docsUrl: String(report.docsUrl ?? ""),
    agentModel: report.byok
      ? { provider: String(report.byok.provider), modelId: String(report.byok.modelId) }
      : (report.agentModel ?? null),
    scores: {
      before: num(s.before),
      after: num(s.after),
      total: num(s.total),
      cleanBefore: num(s.cleanBefore),
      cleanAfter: num(s.cleanAfter),
      cleanTotal: num(s.cleanTotal),
    },
    runCost: c
      ? { costUsd: num(c.costUsd), inputTokens: num(c.inputTokens), outputTokens: num(c.outputTokens) }
      : null,
    questions: (report.questions ?? []).map((q) => ({
      question: String(q.question ?? ""),
      type: String(q.type ?? ""),
      before: side(q.before),
      after: side(q.after),
      overlap: q.overlap === true,
      // Only present when the run stored evidence (older runs have none).
      ...(Array.isArray(q.evidence) ? { evidence: q.evidence.map((e) => ({ fact: String(e.fact ?? ""), quote: String(e.quote ?? "") })) } : {}),
      ...(q.noEvidence === true ? { noEvidence: true } : {}),
    })),
    lesson: String(report.lesson ?? ""),
  };
  return JSON.stringify(out, null, 2) + "\n";
}
