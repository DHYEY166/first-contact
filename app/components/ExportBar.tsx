"use client";
import { useEffect, useRef, useState } from "react";
import {
  buildExportFilename,
  buildLlmsTxt,
  buildReportJson,
  buildSkillMd,
  type ExportKind,
  type ExportReport,
} from "@/lib/exports.mjs";
import styles from "../page.module.css";

const MIME: Record<ExportKind, string> = {
  skill: "text/markdown;charset=utf-8",
  llms: "text/plain;charset=utf-8",
  report: "application/json;charset=utf-8",
};

function download(report: ExportReport, kind: ExportKind, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: MIME[kind] }));
  const a = document.createElement("a");
  a.href = url;
  a.download = buildExportFilename(report.docsUrl, kind);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** One-click exports. Everything is built and downloaded in the browser, so no sign-in or request is needed. */
export default function ExportBar({ report }: { report: ExportReport }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copySkill = async () => {
    const text = buildSkillMd(report);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={styles.exportBar} role="group" aria-label="Export">
      <button type="button" className={styles.copy} onClick={copySkill} aria-live="polite">
        {copied ? "Copied" : "Copy SKILL.md"}
      </button>
      <button
        type="button"
        className={styles.copy}
        aria-label="Download SKILL.md"
        onClick={() => download(report, "skill", buildSkillMd(report))}>
        SKILL.md
      </button>
      <button
        type="button"
        className={styles.copy}
        aria-label="Download llms.txt"
        onClick={() => download(report, "llms", buildLlmsTxt(report))}>
        llms.txt
      </button>
      <button
        type="button"
        className={styles.copy}
        aria-label="Download JSON"
        onClick={() => download(report, "report", buildReportJson(report))}>
        JSON
      </button>
    </div>
  );
}
