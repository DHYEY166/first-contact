import { formatCostUsd, resolveCuratedModel, type ModelKey } from "@/lib/cost.mjs";
import { BYOK_PROVIDER_LABELS, type ByokInfo } from "@/lib/byok.mjs";
import type { RunCost } from "@/lib/saved-run";
import styles from "../page.module.css";

/** Agent model and exact run cost. Renders nothing for runs saved before cost tracking. */
export default function RunCostCard({
  agentModel,
  byok,
  runCost,
}: {
  agentModel?: ModelKey;
  byok?: ByokInfo;
  runCost?: RunCost;
}) {
  const model = agentModel ? resolveCuratedModel(agentModel) : null;
  if (!model && !byok && !runCost) return null;
  const tokens = runCost
    ? `${runCost.inputTokens.toLocaleString("en-US")} input tokens · ${runCost.outputTokens.toLocaleString("en-US")} output tokens`
    : "";
  if (byok) {
    const provider = BYOK_PROVIDER_LABELS[byok.provider];
    return (
      <section className={styles.card} aria-label="Run cost">
        <div className={styles.cardTitle}>Agent model and run cost</div>
        <p className={styles.hint}>
          Agent model: {provider} · {byok.modelId}
        </p>
        <p className={styles.hint}>
          {tokens && <>Tokens: {tokens} · </>}
          <strong>Billed to your {provider} key</strong>
        </p>
      </section>
    );
  }
  return (
    <section className={styles.card} aria-label="Run cost">
      <div className={styles.cardTitle}>Agent model and run cost</div>
      {model && <p className={styles.hint}>Agent model: {model.label}</p>}
      {runCost && (
        <p className={styles.hint}>
          Run cost: <strong>{formatCostUsd(runCost.costUsd ?? 0)}</strong> · {tokens}
        </p>
      )}
    </section>
  );
}
