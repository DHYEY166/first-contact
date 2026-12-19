// Pure builders for the 1-click report exports. No I/O, no React: safe in client and server code.
// Input is a plain "export report" (see exports.d.mts). Only whitelisted fields are ever copied out,
// so a stray secret on the input object cannot reach an export.

const MODEL_LABELS = { "haiku-4-5": "Claude Haiku 4.5", "nova-pro": "Amazon Nova Pro", "nova-lite": "Amazon Nova Lite" };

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

function modelLabel(report) {
  if (report.byok && report.byok.provider && report.byok.modelId) return `${report.byok.provider}/${report.byok.modelId}`;
  if (report.agentModel) return MODEL_LABELS[report.agentModel] ?? String(report.agentModel);
  return "unknown";
}

function oneLine(s) {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}

function hostOf(docsUrl) {
  const u = parseUrl(docsUrl);
  return u ? u.hostname.replace(/^www\./i, "") : oneLine(docsUrl) || "the documentation";
}

function scoreLine(report) {
  const s = report.scores ?? {};
  const total = Number.isFinite(s.total) ? s.total : 0;
  return `${s.before ?? 0}/${total} -> ${s.after ?? 0}/${total}`;
}

/** An Agent Skill: YAML frontmatter (name, description), the lesson, then a short verified-metadata note. */
export function buildSkillMd(report) {
  const host = hostOf(report.docsUrl);
  const description = oneLine(
    `Load when an agent needs to use or write code against ${host} (docs: ${oneLine(report.docsUrl)}). ` +
      `Contains verified facts, gotchas and correct usage that models often get wrong without the docs.`,
  );
  const lesson = String(report.lesson ?? "").trim();
  return [
    "---",
    `name: ${slugFromUrl(report.docsUrl)}`,
    // JSON strings are valid YAML double-quoted scalars, so quotes, colons and unicode are all safe.
    `description: ${JSON.stringify(description)}`,
    "---",
    "",
    lesson,
    "",
    "---",
    "",
    "<!-- Verified by First Contact -->",
    `- Source: ${oneLine(report.docsUrl)}`,
    `- Model tested: ${modelLabel(report)}`,
    `- Score on hidden questions (before -> after this lesson): ${scoreLine(report)}`,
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
  const host = hostOf(report.docsUrl);
  const docsUrl = oneLine(report.docsUrl);
  const links = [];
  if (parseUrl(docsUrl)) links.push(docsUrl);
  for (const u of extractUrls(report.lesson)) if (!links.includes(u)) links.push(u);
  const facts = extractFacts(report.lesson);
  const lines = [
    `# ${host}`,
    "",
    `> Verified guidance for AI agents using ${host}, distilled from its documentation and checked with hidden questions (${scoreLine(report)}).`,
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
    })),
    lesson: String(report.lesson ?? ""),
  };
  return JSON.stringify(out, null, 2) + "\n";
}
