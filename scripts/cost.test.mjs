import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CURATED_MODELS,
  bedrockModelIdFor,
  calculateCostUsd,
  formatCostUsd,
  resolveCuratedModel,
} from "../lib/cost.mjs";

test("catalog has the three curated models", () => {
  assert.deepEqual(Object.keys(CURATED_MODELS), ["haiku-4-5", "nova-pro", "nova-lite"]);
  const h = CURATED_MODELS["haiku-4-5"];
  assert.equal(h.label, "Claude Haiku 4.5");
  assert.equal(h.envVar, "BEDROCK_MODEL_ID");
  assert.equal(h.defaultModelId, "us.anthropic.claude-haiku-4-5-20251001-v1:0");
  assert.equal(CURATED_MODELS["nova-pro"].defaultModelId, "us.amazon.nova-pro-v1:0");
  assert.equal(CURATED_MODELS["nova-lite"].envVar, "NOVA_LITE_BEDROCK_MODEL_ID");
});

test("resolveCuratedModel defaults to haiku-4-5 when omitted", () => {
  assert.equal(resolveCuratedModel().key, "haiku-4-5");
  assert.equal(resolveCuratedModel(undefined).key, "haiku-4-5");
  assert.equal(resolveCuratedModel("nova-lite").key, "nova-lite");
});

test("resolveCuratedModel rejects anything outside the allowlist", () => {
  for (const bad of [
    "gpt-4",
    "",
    " haiku-4-5",
    "HAIKU-4-5",
    "us.amazon.nova-pro-v1:0",
    "us.anthropic.claude-haiku-4-5-20251001-v1:0",
    "__proto__",
    "constructor",
    "toString",
    null,
    0,
    {},
    ["nova-pro"],
  ]) {
    assert.equal(resolveCuratedModel(bad), null, `should reject ${JSON.stringify(bad)}`);
  }
});

test("calculateCostUsd is exact for all models", () => {
  assert.equal(calculateCostUsd("haiku-4-5", 1_000_000, 1_000_000), 6.6);
  assert.equal(calculateCostUsd("haiku-4-5", 1_000_000, 0), 1.1);
  assert.equal(calculateCostUsd("haiku-4-5", 0, 1_000_000), 5.5);
  assert.equal(calculateCostUsd("nova-pro", 1_000_000, 1_000_000), 4);
  assert.equal(calculateCostUsd("nova-pro", 250_000, 125_000), 0.6);
  assert.equal(calculateCostUsd("nova-lite", 1_000_000, 1_000_000), 0.3);
  assert.equal(calculateCostUsd("nova-lite", 100_000, 50_000), 0.018);
  // 1234 in, 567 out on haiku: (1234*110 + 567*550) / 1e8
  assert.equal(calculateCostUsd("haiku-4-5", 1234, 567), (1234 * 110 + 567 * 550) / 1e8);
  assert.equal(calculateCostUsd("nova-pro", 3, 7), (3 * 80 + 7 * 320) / 1e8);
  assert.equal(calculateCostUsd("nova-lite", 1, 1), (6 + 24) / 1e8);
});

test("calculateCostUsd handles zero tokens and bad input", () => {
  for (const k of Object.keys(CURATED_MODELS)) assert.equal(calculateCostUsd(k, 0, 0), 0);
  assert.throws(() => calculateCostUsd("gpt-4", 1, 1), /Unknown model/);
  assert.throws(() => calculateCostUsd(undefined, 1, 1), /Unknown model/);
  assert.throws(() => calculateCostUsd("nova-pro", -1, 0), /non-negative/);
  assert.throws(() => calculateCostUsd("nova-pro", 1.5, 0), /non-negative/);
  assert.throws(() => calculateCostUsd("nova-pro", 0, NaN), /non-negative/);
});

test("formatCostUsd", () => {
  assert.equal(formatCostUsd(0), "$0.00");
  assert.equal(formatCostUsd(0.0042), "$0.0042");
  assert.equal(formatCostUsd(0.000012), "$0.0000");
  assert.equal(formatCostUsd(0.024), "$0.024");
  assert.equal(formatCostUsd(0.5), "$0.500");
  assert.equal(formatCostUsd(1), "$1.00");
  assert.equal(formatCostUsd(1.25), "$1.25");
  assert.equal(formatCostUsd(12.3456), "$12.35");
  assert.equal(formatCostUsd(NaN), "$0.00");
});

test("bedrockModelIdFor uses the env var, else the default", () => {
  const m = CURATED_MODELS["nova-pro"];
  assert.equal(bedrockModelIdFor(m, {}), "us.amazon.nova-pro-v1:0");
  assert.equal(bedrockModelIdFor(m, { NOVA_PRO_BEDROCK_MODEL_ID: "custom-id" }), "custom-id");
  assert.equal(bedrockModelIdFor(m, { NOVA_PRO_BEDROCK_MODEL_ID: "  " }), "us.amazon.nova-pro-v1:0");
});
