import { formatCostUsd, resolveCuratedModel, type ModelKey } from "@/lib/cost.mjs";
import type { RunCost } from "@/lib/saved-run";
import styles from "../page.module.css";

/** Agent model and exact run cost. Renders nothing for runs saved before cost tracking. */
export default function RunCostCard({ agentModel, runCost }: { agentModel?: ModelKey; runCost?: RunCost }) {
  const model = agentModel ? resolveCuratedModel(agentModel) : null;
  if (!model && !runCost) return null;
  return (
    <section className={styles.card} aria-label="Run cost">
      <div className={styles.cardTitle}>Agent model and run cost</div>
      {model && <p className={styles.hint}>Agent model: {model.label}</p>}
      {runCost && (
        <p className={styles.hint}>
          Run cost: <strong>{formatCostUsd(runCost.costUsd)}</strong> · {runCost.inputTokens.toLocaleString("en-US")} input
          tokens · {runCost.outputTokens.toLocaleString("en-US")} output tokens
        </p>
      )}
    </section>
  );
}
