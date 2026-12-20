"use client";
// The bring-your-own-key form: provider, masked key, "Load my models", model dropdown and custom model ID.
// Shared by the single-URL and Docs Suite flows (both render the same picker). The key lives only in the
// parent's state: it is sent to /api/byok/models in a POST body and to the run routes in headers, never
// stored or logged.
import { useEffect, useMemo, useRef, useState } from "react";
import { BYOK_PROVIDERS, BYOK_PROVIDER_LABELS, type ByokProvider } from "@/lib/byok.mjs";
import { buildModelList, type ByokModelOption } from "@/lib/byok-models.mjs";
import { lookupByokPrice } from "@/lib/cost.mjs";
import { toBase64 } from "@/lib/client-api";
import styles from "../page.module.css";
export const CUSTOM_MODEL = "__custom__";
/** Show the quick filter once the loaded list has more than this many models. */
export const FILTER_THRESHOLD = 15;
const KEY_PLACEHOLDERS: Record<ByokProvider, string> = {
  anthropic: "sk-ant-…",
  openai: "sk-…",
  gemini: "AIza…",
  openrouter: "sk-or-…",
};
const money = (n: number) => `$${n.toFixed(2)}`;
function rateText(provider: ByokProvider, id: string): string {
  const p = lookupByokPrice(provider, id);
  return p ? ` · ${money(p.inputPerMillion)} in / ${money(p.outputPerMillion)} out per 1M` : "";
}
interface Props {
  provider: ByokProvider;
  onProviderChange: (next: ByokProvider) => void;
  /** The selected model ID, or CUSTOM_MODEL. */
  preset: string;
  onPresetChange: (id: string) => void;
  customModel: string;
  onCustomModelChange: (value: string) => void;
  apiKey: string;
  onApiKeyChange: (value: string) => void;
  disabled?: boolean;
}
export default function ByokFields(p: Props) {
  const { provider, preset, apiKey } = p;
  const label = BYOK_PROVIDER_LABELS[provider];
  const [loaded, setLoaded] = useState<ByokModelOption[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [filter, setFilter] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const presets = useMemo(() => buildModelList(provider, undefined), [provider]);
  const options = loaded ?? presets;
  const curated = options.filter((m) => m.curated);
  const others = options.filter((m) => !m.curated);
  const needle = filter.trim().toLowerCase();
  const shown = needle
    ? others.filter((m) => m.id.toLowerCase().includes(needle) || m.label.toLowerCase().includes(needle))
    : others;
  // Keep the chosen model in the list even when the filter hides it, so the select never shows a blank value.
  const chosenLive = others.find((m) => m.id === preset);
  const shownWithChosen = chosenLive && !shown.includes(chosenLive) ? [chosenLive, ...shown] : shown;
  const showFilter = !!loaded && others.length > FILTER_THRESHOLD;
  const { onPresetChange } = p;
  const reset = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoaded(null);
    setLoading(false);
    setLoadError("");
    setFilter("");
  };
  // A new provider has its own models: drop the old list and any request still in flight.
  useEffect(() => {
    reset();
    return () => abortRef.current?.abort();
  }, [provider]);
  // Without a key there is nothing loaded to keep. Fall back to a curated model if a loaded one was chosen.
  useEffect(() => {
    if (apiKey.trim()) return;
    reset();
    if (preset !== CUSTOM_MODEL && !presets.some((m) => m.id === preset)) onPresetChange(presets[0].id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey]);
  const loadModels = async () => {
    if (!apiKey.trim() || loading) return;
    abortRef.current?.abort();
    const ctl = new AbortController();
    abortRef.current = ctl;
    setLoading(true);
    setLoadError("");
    try {
      const resp = await fetch("/api/byok/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ payload: toBase64(JSON.stringify({ provider, apiKey: apiKey.trim() })) }),
        cache: "no-store",
        signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(20_000)]),
      });
      let data: { models?: ByokModelOption[]; error?: string } | null = null;
      try {
        data = await resp.json();
      } catch {
        // Non-JSON body, for example a gateway error page.
      }
      if (ctl.signal.aborted) return;
      if (!resp.ok || !data || !Array.isArray(data.models)) {
        setLoadError(data?.error ?? `Could not load models (HTTP ${resp.status}).`);
        return;
      }
      setLoaded(data.models);
      setFilter("");
    } catch (err) {
      if (ctl.signal.aborted) return;
      setLoadError(
        (err as Error).name === "TimeoutError" ? `${label} took too long to answer.` : "Could not reach the server. Check your connection."
      );
    } finally {
      if (abortRef.current === ctl) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  };
  const chosenId = preset === CUSTOM_MODEL ? p.customModel.trim() : preset;
  const unpriced = !!chosenId && !lookupByokPrice(provider, chosenId);
  return (
    <div className={styles.byokGrid}>
      <label className={styles.byokField}>
        <span className={styles.byokLabel}>Provider</span>
        <select
          className={styles.select}
          value={provider}
          disabled={p.disabled}
          onChange={(e) => p.onProviderChange(e.target.value as ByokProvider)}
        >
          {BYOK_PROVIDERS.map((id) => (
            <option key={id} value={id}>
              {BYOK_PROVIDER_LABELS[id]}
            </option>
          ))}
        </select>
      </label>
      <label className={styles.byokField}>
        <span className={styles.byokLabel}>Model</span>
        <select className={styles.select} value={preset} disabled={p.disabled} onChange={(e) => p.onPresetChange(e.target.value)}>
          <optgroup label="Recommended (exact USD cost)">
            {curated.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id}
                {rateText(provider, m.id)}
              </option>
            ))}
          </optgroup>
          {loaded && (
            <optgroup label={`All account models (${others.length})`}>
              {shownWithChosen.map((m) => (
                <option key={m.id} value={m.id} title={m.label}>
                  {m.id}
                </option>
              ))}
            </optgroup>
          )}
          <option value={CUSTOM_MODEL}>Custom model ID…</option>
        </select>
      </label>
      <div className={`${styles.byokField} ${styles.byokWide}`}>
        <label className={styles.byokLabel} htmlFor="byok-key">
          {label} API key
        </label>
        <span className={styles.byokKeyRow}>
          <input
            id="byok-key"
            className={`${styles.input} ${styles.mono}`}
            type="password"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder={KEY_PLACEHOLDERS[provider]}
            value={apiKey}
            disabled={p.disabled}
            onChange={(e) => p.onApiKeyChange(e.target.value)}
          />
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => void loadModels()}
            disabled={p.disabled || loading || !apiKey.trim()}
          >
            {loading ? "Loading…" : loaded ? "Reload models" : "Load my models"}
          </button>
          <button type="button" className={styles.linkButton} onClick={() => p.onApiKeyChange("")} disabled={p.disabled || !apiKey}>
            Clear
          </button>
        </span>
      </div>
      {loadError && (
        <p className={`${styles.byokWide} ${styles.byokError}`} role="alert">
          {loadError}
        </p>
      )}
      {showFilter && (
        <label className={`${styles.byokField} ${styles.byokWide}`}>
          <span className={styles.byokLabel}>
            Filter {others.length} models{needle ? ` (${shown.length} match)` : ""}
          </span>
          <input
            className={`${styles.input} ${styles.mono}`}
            type="search"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="Type to narrow the list, for example claude or llama"
            value={filter}
            disabled={p.disabled}
            onChange={(e) => setFilter(e.target.value)}
          />
        </label>
      )}
      {preset === CUSTOM_MODEL && (
        <label className={`${styles.byokField} ${styles.byokWide}`}>
          <span className={styles.byokLabel}>Custom model ID</span>
          <input
            className={`${styles.input} ${styles.mono}`}
            type="text"
            autoCapitalize="none"
            autoCorrect="off"
            autoComplete="off"
            spellCheck={false}
            placeholder={provider === "openrouter" ? "vendor/model, for example mistralai/mistral-small" : "Model ID, for example gpt-6-luna"}
            value={p.customModel}
            disabled={p.disabled}
            onChange={(e) => p.onCustomModelChange(e.target.value)}
          />
        </label>
      )}
      {unpriced && (
        <p className={`${styles.byokWide} ${styles.byokHint}`}>
          No exact USD rate for this model. The report shows real token counts and &ldquo;Custom rate&rdquo; instead of a dollar figure.
        </p>
      )}
    </div>
  );
}
