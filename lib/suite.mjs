// Pure helpers for the Multi-URL Docs Suite. No I/O, no React: safe in client and server code.
// A suite "item" is one URL of a suite, joined with its saved run when it succeeded:
// { url, runId, status: "ok" | "error", error?, lesson?, cleanBefore?, cleanAfter?, cleanTotal?,
//   allBefore?, allAfter?, allTotal?, overlapCount?, costUsd? }
import { slugFromUrl } from "./exports.mjs";

export const MIN_SUITE_URLS = 2;
export const MAX_SUITE_URLS = 5;

/** Splits text by line, trims, drops blanks, dedupes in order, and requires 2 to 5 valid http(s) URLs. */
export function parseSuiteUrls(rawText) {
  const fail = (error) => ({ urls: [], error });
  if (typeof rawText !== "string") return fail("Enter 2 to 5 docs URLs, one per line.");
  const urls = [];
  for (const line of rawText.split(/\r?\n/)) {
    const entry = line.trim();
    if (!entry || urls.includes(entry)) continue;
    if (!/^https?:\/\//i.test(entry)) return fail(`"${entry}" must start with http:// or https://.`);
    try {
      new URL(entry);
    } catch {
      return fail(`"${entry}" is not a valid URL.`);
    }
    urls.push(entry);
  }
  if (urls.length < MIN_SUITE_URLS) return fail(`Enter at least ${MIN_SUITE_URLS} different docs URLs, one per line.`);
  if (urls.length > MAX_SUITE_URLS) return fail(`A suite takes at most ${MAX_SUITE_URLS} URLs. You entered ${urls.length}.`);
  return { urls, error: null };
}

const num = (n) => (typeof n === "number" && Number.isFinite(n) ? n : 0);
const isOk = (item) => item?.status === "ok";

/** Totals across a suite. Score fields add up succeeded items only. */
export function computeSuiteSummary(items) {
  const list = Array.isArray(items) ? items : [];
  const ok = list.filter(isOk);
  const sum = (key) => ok.reduce((t, i) => t + num(i[key]), 0);
  const costs = list.map((i) => i?.costUsd).filter((c) => typeof c === "number" && Number.isFinite(c));
  return {
    succeededCount: ok.length,
    failedCount: list.length - ok.length,
    cleanBefore: sum("cleanBefore"),
    cleanAfter: sum("cleanAfter"),
    cleanTotal: sum("cleanTotal"),
    allBefore: sum("allBefore"),
    allAfter: sum("allAfter"),
    allTotal: sum("allTotal"),
    totalCostUsd: costs.length ? Math.round(costs.reduce((t, c) => t + c, 0) * 1e8) / 1e8 : null,
  };
}

const MODEL_LABELS = { "haiku-4-5": "Claude Haiku 4.5", "nova-pro": "Amazon Nova Pro", "nova-lite": "Amazon Nova Lite" };
const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const modelLabel = (m) => (m ? (MODEL_LABELS[m] ?? oneLine(m)) : "unknown");
const date = (createdAt) => {
  const d = new Date(createdAt);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
};
function hostOf(url) {
  try {
    return new URL(String(url).trim()).hostname.replace(/^www\./i, "");
  } catch {
    return oneLine(url) || "docs";
  }
}
const cell = (s) => oneLine(s).replace(/\|/g, "\\|");
const scoreText = (before, after, total) => (num(total) > 0 ? `${num(before)}/${num(total)} -> ${num(after)}/${num(total)}` : "n/a");
const suiteName = (name) => oneLine(name) || "Docs suite";

/** Pushes lesson headings below the "##" URL heading and outside code fences, so the output has one clean outline. */
function demoteHeadings(lesson) {
  let inCode = false;
  return String(lesson ?? "")
    .trim()
    .split(/\r?\n/)
    .map((line) => {
      if (line.trim().startsWith("```")) inCode = !inCode;
      return !inCode && /^#{1,6}\s/.test(line) ? `###${line.replace(/^#{1,6}/, "")}` : line;
    })
    .join("\n");
}

/** One Agent Skill for the whole suite: frontmatter, an aggregate table, then each succeeded URL's lesson under "##". */
export function buildCombinedSkillMd({ name, agentModel, createdAt, items }) {
  const ok = (items ?? []).filter(isOk);
  const s = computeSuiteSummary(items);
  const title = suiteName(name);
  const hosts = [...new Set(ok.map((i) => hostOf(i.url)))].join(", ");
  const description = oneLine(
    `Load when an agent needs to use or write code against these docs: ${hosts || title}. ` +
      `Contains verified facts, gotchas and correct usage that models often get wrong without the docs.`,
  );
  const lines = [
    "---",
    `name: ${slugFromUrl(title)}`,
    // JSON strings are valid YAML double-quoted scalars, so quotes, colons and unicode are all safe.
    `description: ${JSON.stringify(description)}`,
    "---",
    "",
    `# ${title}`,
    "",
    `Model tested: ${modelLabel(agentModel)}${date(createdAt) ? ` · ${date(createdAt)}` : ""}`,
    "",
    "| URL | Clean score (before -> after) | All hidden (before -> after) |",
    "| --- | --- | --- |",
    ...ok.map((i) => `| ${cell(i.url)} | ${scoreText(i.cleanBefore, i.cleanAfter, i.cleanTotal)} | ${scoreText(i.allBefore, i.allAfter, i.allTotal)} |`),
    `| **Total (${s.succeededCount} URLs)** | ${scoreText(s.cleanBefore, s.cleanAfter, s.cleanTotal)} | ${scoreText(s.allBefore, s.allAfter, s.allTotal)} |`,
    "",
  ];
  for (const i of ok) {
    lines.push(`## ${oneLine(i.url)}`, "", demoteHeadings(i.lesson), "");
  }
  lines.push("---", "", "<!-- Verified by First Contact -->", "");
  return lines.join("\n");
}

/** One llms.txt per llmstxt.org: H1 title, blockquote summary, a Docs link list, then a guidance section per URL. */
export function buildCombinedLlmsTxt({ name, agentModel, createdAt, items }) {
  const ok = (items ?? []).filter(isOk);
  const s = computeSuiteSummary(items);
  const lines = [
    `# ${suiteName(name)}`,
    "",
    `> Verified guidance for AI agents using ${ok.length} documentation sites, checked with hidden questions (clean score ${scoreText(s.cleanBefore, s.cleanAfter, s.cleanTotal)}). Model tested: ${modelLabel(agentModel)}${date(createdAt) ? `, ${date(createdAt)}` : ""}.`,
    "",
    "## Docs",
    "",
    ...ok.map((i) => `- [${oneLine(i.url)}](${oneLine(i.url)})`),
    "",
  ];
  for (const i of ok) {
    lines.push(`## ${hostOf(i.url)}`, "", `Source: ${oneLine(i.url)}`, "", demoteHeadings(i.lesson), "");
  }
  return lines.join("\n");
}

/** Whitelisted, structured JSON for the whole suite. Failed URLs keep their error and no scores. */
export function buildCombinedSuiteJson(suite, items) {
  const list = Array.isArray(items) ? items : [];
  const results = list.map((i) =>
    isOk(i)
      ? {
          url: i.url,
          runId: i.runId ?? null,
          status: "ok",
          scores: {
            cleanBefore: num(i.cleanBefore),
            cleanAfter: num(i.cleanAfter),
            cleanTotal: num(i.cleanTotal),
            allBefore: num(i.allBefore),
            allAfter: num(i.allAfter),
            allTotal: num(i.allTotal),
            overlapCount: num(i.overlapCount),
          },
          costUsd: typeof i.costUsd === "number" && Number.isFinite(i.costUsd) ? i.costUsd : null,
          lesson: String(i.lesson ?? ""),
        }
      : { url: i?.url ?? "", runId: i?.runId ?? null, status: "error", error: oneLine(i?.error) || "Failed" },
  );
  return {
    id: suite?.id ?? null,
    name: suiteName(suite?.name),
    agentModel: suite?.agentModel ?? null,
    createdAt: suite?.createdAt ?? null,
    summary: computeSuiteSummary(list),
    results,
  };
}

/** Download filename for a suite export: `<slug>-suite-SKILL.md`, `-llms.txt`, `-report.json`. */
export function buildSuiteFilename(name, kind) {
  const suffix = { skill: "SKILL.md", llms: "llms.txt", report: "report.json" }[kind];
  if (!suffix) throw new Error(`Unknown export kind: ${String(kind)}`);
  return `${slugFromUrl(suiteName(name))}-suite-${suffix}`;
}
