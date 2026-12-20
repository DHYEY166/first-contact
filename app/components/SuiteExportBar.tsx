"use client";
import { useEffect, useRef, useState } from "react";
import {
  buildCombinedLlmsTxt,
  buildCombinedSkillMd,
  buildCombinedSuiteJson,
  buildSuiteFilename,
  type SuiteExportKind,
  type SuiteItem,
} from "@/lib/suite.mjs";
import styles from "../page.module.css";

const MIME: Record<SuiteExportKind, string> = {
  skill: "text/markdown;charset=utf-8",
  llms: "text/plain;charset=utf-8",
  report: "application/json;charset=utf-8",
};

interface SuiteExportData {
  id: string;
  name: string;
  agentModel: string | null;
  createdAt: string;
  items: SuiteItem[];
}

function download(suite: SuiteExportData, kind: SuiteExportKind, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: MIME[kind] }));
  const a = document.createElement("a");
  a.href = url;
  a.download = buildSuiteFilename(suite.name, kind);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Combined suite exports. Built and downloaded in the browser, so no sign-in or request is needed. */
export default function SuiteExportBar({ suite }: { suite: SuiteExportData }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const skill = () => buildCombinedSkillMd(suite);
  const copySkill = async () => {
    const text = skill();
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
        onClick={() => download(suite, "skill", skill())}>
        SKILL.md
      </button>
      <button
        type="button"
        className={styles.copy}
        aria-label="Download llms.txt"
        onClick={() => download(suite, "llms", buildCombinedLlmsTxt(suite))}>
        llms.txt
      </button>
      <button
        type="button"
        className={styles.copy}
        aria-label="Download JSON"
        onClick={() => download(suite, "report", JSON.stringify(buildCombinedSuiteJson(suite, suite.items), null, 2) + "\n")}
      >
        JSON
      </button>
    </div>
  );
}
