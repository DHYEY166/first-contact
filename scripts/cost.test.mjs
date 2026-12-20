import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BYOK_PRICING,
  CURATED_MODELS,
  calculateByokCostUsd,
  lookupByokPrice,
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
test("BYOK pricing map covers the curated presets of all four providers", () => {
  assert.deepEqual(Object.keys(BYOK_PRICING), ["anthropic", "openai", "gemini", "openrouter"]);
  const rates = (p, id) => [BYOK_PRICING[p][id].inputPerMillion, BYOK_PRICING[p][id].outputPerMillion];
  assert.deepEqual(rates("anthropic", "claude-haiku-4-5-20251001"), [1, 5]);
  assert.deepEqual(rates("anthropic", "claude-sonnet-4-6"), [3, 15]);
  assert.deepEqual(rates("anthropic", "claude-sonnet-5-5"), [2, 10]);
  assert.deepEqual(rates("anthropic", "claude-haiku-5-5"), [0.1, 0.5]);
  assert.deepEqual(rates("openai", "gpt-6.1-terra"), [1, 5]);
  assert.deepEqual(rates("openai", "gpt-6.2-sol"), [2, 10]);
  assert.deepEqual(rates("openai", "gpt-6-luna"), [0.1, 0.5]);
  assert.deepEqual(rates("gemini", "gemini-3.5-flash-lite"), [0.3, 2.5]);
  assert.deepEqual(rates("gemini", "gemini-3.1-flash-lite"), [0.25, 1.5]);
  assert.deepEqual(rates("openrouter", "anthropic/claude-haiku-4.5"), [1, 5]);
  assert.deepEqual(rates("openrouter", "openai/gpt-6-luna"), [0.1, 0.5]);
  assert.deepEqual(rates("openrouter", "google/gemini-3.5-flash-lite"), [0.3, 2.5]);
  assert.deepEqual(rates("openrouter", "deepseek/deepseek-chat-v3-0324"), [0.25, 1]);
  assert.deepEqual(rates("openrouter", "meta-llama/llama-3.3-70b-instruct"), [0.59, 0.79]);
  assert.equal(BYOK_PRICING.anthropic["claude-haiku-5-5"].note, "prompts up to 100k tokens");
  assert.equal(BYOK_PRICING.openai["gpt-6-luna"].note, "short-context rate");
});
test("calculateByokCostUsd is exact for every priced model", () => {
  for (const [provider, table] of Object.entries(BYOK_PRICING)) {
    for (const [id, p] of Object.entries(table)) {
      assert.equal(calculateByokCostUsd(provider, id, 1_000_000, 0), p.inputPerMillion, `${provider}/${id} in`);
      assert.equal(calculateByokCostUsd(provider, id, 0, 1_000_000), p.outputPerMillion, `${provider}/${id} out`);
      assert.equal(calculateByokCostUsd(provider, id, 0, 0), 0);
    }
  }
  assert.equal(calculateByokCostUsd("openai", "gpt-6.1-terra", 1234, 567), (1234 * 1000 + 567 * 5000) / 1e9);
  assert.equal(calculateByokCostUsd("openrouter", "meta-llama/llama-3.3-70b-instruct", 1_000_000, 1_000_000), 1.38);
  assert.equal(calculateByokCostUsd("gemini", "gemini-3.1-flash-lite", 200_000, 100_000), 0.2);
});
test("an unpriced BYOK model has a null cost, never 0", () => {
  for (const [provider, id] of [
    ["openai", "gpt-4.1"],
    ["openai", "gpt-4o"], // retired preset, now unpriced
    ["openai", "gpt-4o-mini"],
    ["anthropic", "claude-opus-4-1"],
    ["gemini", "gemini-2.5-flash"],
    ["openrouter", "mistralai/mistral-small"],
    ["openrouter", "openai/gpt-4o-mini"],
    ["openrouter", "gpt-6-luna"], // a bare ID is not the OpenRouter ID
    ["openai", "claude-haiku-4-5-20251001"], // priced for Anthropic only
    ["openai", "GPT-4O-MINI"],
    ["openai", "__proto__"],
    ["openai", "constructor"],
    ["nope", "gpt-4o"],
  ]) {
    assert.equal(lookupByokPrice(provider, id), null, `${provider}/${id}`);
    assert.equal(calculateByokCostUsd(provider, id, 5000, 700), null, `${provider}/${id}`);
  }
  assert.equal(calculateByokCostUsd("openai", "gpt-4.1", 0, 0), null);
  assert.throws(() => calculateByokCostUsd("openai", "gpt-4.1", -1, 0), /non-negative/);
  assert.throws(() => calculateByokCostUsd("openai", "gpt-4o", 1.5, 0), /non-negative/);
});
