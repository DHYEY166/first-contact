import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MODELS_URLS,
  COMPAT_BASE_URLS,
  buildModelList,
  fetchByokModels,
  modelsRequestHeaders,
  parseModelsRequest,
} from "../lib/byok-models.mjs";
import { BYOK_MODEL_PRESETS } from "../lib/byok.mjs";
const KEY = "sk-test-SECRET-key-0123456789";
const ids = (list) => list.map((m) => m.id);
const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
/** A fetch double that records every call and answers with `reply`. */
function mockFetch(reply) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return typeof reply === "function" ? reply(url, init) : reply;
  };
  fn.calls = calls;
  return fn;
}
// ── Request parsing ──
test("parseModelsRequest accepts each provider and trims the key", () => {
  for (const provider of ["anthropic", "openai", "gemini", "openrouter"]) {
    assert.deepEqual(parseModelsRequest({ provider, apiKey: `  ${KEY} ` }), { ok: true, provider, apiKey: KEY });
  }
});
test("parseModelsRequest rejects bad bodies with fixed text", () => {
  for (const body of [null, [], "x", 7, {}, { provider: "bedrock", apiKey: KEY }, { provider: "openai" }, { provider: "openai", apiKey: "  " }, { provider: "openai", apiKey: 5 }, { apiKey: KEY }]) {
    const r = parseModelsRequest(body);
    assert.equal(r.ok, false, JSON.stringify(body));
    assert.equal(r.status, 400);
    assert.ok(!r.error.includes(KEY));
  }
  const long = parseModelsRequest({ provider: "openai", apiKey: "k".repeat(513) });
  assert.equal(long.ok, false);
  assert.ok(!long.error.includes("kkkk"));
  // A bad provider is never echoed back.
  assert.ok(!parseModelsRequest({ provider: "<script>x", apiKey: KEY }).error.includes("<script>"));
});
// ── Request shape per provider ──
test("each provider is called at its documented URL with its own credential header", async () => {
  const expect = {
    anthropic: { url: "https://api.anthropic.com/v1/models?limit=1000", header: ["x-api-key", KEY] },
    openai: { url: "https://api.openai.com/v1/models", header: ["Authorization", `Bearer ${KEY}`] },
    gemini: { url: "https://generativelanguage.googleapis.com/v1beta/openai/models", header: ["Authorization", `Bearer ${KEY}`] },
    openrouter: { url: "https://openrouter.ai/api/v1/models", header: ["Authorization", `Bearer ${KEY}`] },
  };
  for (const [provider, e] of Object.entries(expect)) {
    const f = mockFetch(json({ data: [] }));
    const r = await fetchByokModels(provider, KEY, { fetchImpl: f });
    assert.equal(r.ok, true, provider);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].url, e.url);
    assert.equal(MODELS_URLS[provider], e.url);
    assert.equal(f.calls[0].init.method, "GET");
    assert.equal(f.calls[0].init.headers[e.header[0]], e.header[1]);
    assert.ok(!f.calls[0].url.includes(KEY), "the key is never in the URL");
    assert.equal(f.calls[0].init.body, undefined);
    assert.ok(f.calls[0].init.signal instanceof AbortSignal);
  }
  assert.equal(modelsRequestHeaders("anthropic", KEY)["anthropic-version"], "2023-06-01");
  assert.equal(modelsRequestHeaders("openrouter", KEY)["X-Title"], "First Contact");
  assert.equal(modelsRequestHeaders("openai", KEY)["X-Title"], undefined);
  assert.equal(COMPAT_BASE_URLS.gemini, "https://generativelanguage.googleapis.com/v1beta/openai");
  assert.equal(COMPAT_BASE_URLS.openrouter, "https://openrouter.ai/api/v1");
});
// ── Parsing and filtering ──
test("anthropic: curated first, then sorted live models without duplicates", () => {
  const list = buildModelList("anthropic", {
    data: [
      { id: "claude-sonnet-4-6", display_name: "Claude Sonnet 4.6" },
      { id: "claude-opus-4-1-20250805", display_name: "Claude Opus 4.1" },
      { id: "claude-3-5-haiku-20241022", display_name: "Claude Haiku 3.5" },
      { id: "claude-3-5-haiku-20241022", display_name: "dup" },
    ],
  });
  assert.deepEqual(ids(list), [...BYOK_MODEL_PRESETS.anthropic, "claude-3-5-haiku-20241022", "claude-opus-4-1-20250805"]);
  assert.deepEqual(list.map((m) => m.curated), [true, true, true, true, false, false]);
  assert.equal(list.find((m) => m.id === "claude-opus-4-1-20250805").label, "Claude Opus 4.1");
});
test("openai: keeps chat models, drops embeddings, audio, image and other non-chat models", () => {
  const live = [
    "gpt-6-luna", "gpt-4o", "gpt-4.1", "gpt-4.1-nano", "o1", "o1-mini", "o3-mini", "o4-mini", "chatgpt-4o-latest", "gpt-3.5-turbo",
    "text-embedding-3-small", "whisper-1", "tts-1", "tts-1-hd", "dall-e-3", "omni-moderation-latest", "gpt-4o-realtime-preview",
    "gpt-4o-audio-preview", "gpt-image-1", "gpt-4o-transcribe", "sora-2", "babbage-002", "davinci-002", "gpt-3.5-turbo-instruct",
  ];
  const list = buildModelList("openai", { data: live.map((id) => ({ id })) });
  assert.deepEqual(ids(list).slice(0, 3), BYOK_MODEL_PRESETS.openai);
  assert.deepEqual(
    ids(list).slice(3),
    ["chatgpt-4o-latest", "gpt-3.5-turbo", "gpt-4.1", "gpt-4.1-nano", "gpt-4o", "o1", "o1-mini", "o3-mini", "o4-mini"]
  );
});
test("gemini: strips models/ prefix and keeps only gemini chat models", () => {
  const list = buildModelList("gemini", {
    data: [
      { id: "models/gemini-3.5-flash-lite" },
      { id: "models/gemini-2.0-flash" },
      { id: "gemini-1.5-pro" },
      { id: "models/gemini-embedding-001" },
      { id: "models/text-embedding-004" },
      { id: "models/imagen-4.0-generate-001" },
      { id: "models/veo-3.0-generate-001" },
      { id: "models/aqa" },
      { id: "models/gemini-2.5-flash-preview-tts" },
      { id: "models/gemini-2.5-flash-image" },
      { id: "models/gemma-3-27b-it" },
    ],
  });
  assert.deepEqual(ids(list), ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-1.5-pro", "gemini-2.0-flash"]);
  assert.ok(ids(list).every((id) => !id.startsWith("models/")));
  assert.equal(list.filter((m) => m.id === "gemini-3.5-flash-lite").length, 1);
});
test("openrouter: keeps text-in text-out models and uses the display name as label", () => {
  const list = buildModelList("openrouter", {
    data: [
      { id: "mistralai/mistral-small", name: "Mistral: Small", architecture: { input_modalities: ["text"], output_modalities: ["text"] } },
      { id: "openai/gpt-6-luna", name: "dup", architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] } },
      { id: "google/gemini-2.5-flash-image", name: "Image", architecture: { input_modalities: ["text", "image"], output_modalities: ["text", "image"] } },
      { id: "google/lyria-4", name: "Music", architecture: { input_modalities: ["text"], output_modalities: ["audio"] } },
      { id: "x/embedder", name: "Emb", architecture: { input_modalities: ["image"], output_modalities: ["text"] } },
      { id: "acme/no-arch", name: "No arch" },
      { id: "bad id with spaces", name: "Bad" },
      { id: "anthropic/claude-3.5-haiku:beta", architecture: { output_modalities: ["text"] } },
    ],
  });
  assert.deepEqual(ids(list), [
    ...BYOK_MODEL_PRESETS.openrouter,
    "acme/no-arch",
    "anthropic/claude-3.5-haiku:beta",
    "mistralai/mistral-small",
  ]);
  assert.equal(list.find((m) => m.id === "mistralai/mistral-small").label, "Mistral: Small");
  assert.equal(list.find((m) => m.id === "anthropic/claude-3.5-haiku:beta").label, "anthropic/claude-3.5-haiku:beta");
});
test("curated models appear even when the provider list omits them", () => {
  for (const provider of ["anthropic", "openai", "gemini", "openrouter"]) {
    assert.deepEqual(ids(buildModelList(provider, { data: [] })), BYOK_MODEL_PRESETS[provider]);
    assert.deepEqual(ids(buildModelList(provider, undefined)), BYOK_MODEL_PRESETS[provider]);
    assert.ok(buildModelList(provider, undefined).every((m) => m.curated));
  }
});
test("malformed list entries are skipped", () => {
  const list = buildModelList("openai", { data: [null, 5, "gpt-4o", {}, { id: 7 }, { id: "gpt-9-test" }] });
  assert.deepEqual(ids(list).slice(3), ["gpt-9-test"]);
});
test("fetchByokModels returns the parsed list", async () => {
  const r = await fetchByokModels("gemini", KEY, { fetchImpl: mockFetch(json({ data: [{ id: "models/gemini-2.0-flash" }] })) });
  assert.equal(r.ok, true);
  assert.deepEqual(ids(r.models), ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.0-flash"]);
});
// ── Errors never leak the key ──
test("401 and 403 become a 401 with fixed wording", async () => {
  for (const provider of ["anthropic", "openai", "gemini", "openrouter"]) {
    for (const status of [401, 403]) {
      const echo = json({ error: { message: `Incorrect API key provided: ${KEY}` } }, status);
      const r = await fetchByokModels(provider, KEY, { fetchImpl: mockFetch(echo) });
      assert.equal(r.ok, false);
      assert.equal(r.status, 401);
      assert.match(r.error, /rejected/);
      assert.ok(!r.error.includes(KEY) && !r.error.includes("Incorrect"), r.error);
    }
  }
});
test("Gemini's HTTP 400 for a bad key is reported as a rejected key", async () => {
  const r = await fetchByokModels("gemini", KEY, { fetchImpl: mockFetch(json({ error: { message: `API key not valid ${KEY}` } }, 400)) });
  assert.deepEqual([r.ok, r.status], [false, 401]);
  assert.ok(!r.error.includes(KEY));
});
test("provider failures become a 502 with fixed text", async () => {
  for (const status of [400, 404, 429, 500, 503]) {
    const r = await fetchByokModels("openai", KEY, { fetchImpl: mockFetch(json({ error: { message: `boom ${KEY}` } }, status)) });
    if (status === 400 || status === 404 || status === 429 || status >= 500) assert.equal(r.status, 502, String(status));
    assert.ok(!r.error.includes(KEY) && !r.error.includes("boom"));
    assert.match(r.error, new RegExp(`HTTP ${status}`));
  }
});
test("a network error that mentions the key does not leak it", async () => {
  const f = async () => {
    throw new TypeError(`fetch failed for https://x/?key=${KEY}`);
  };
  const r = await fetchByokModels("openrouter", KEY, { fetchImpl: f });
  assert.deepEqual([r.ok, r.status], [false, 502]);
  assert.ok(!r.error.includes(KEY));
  assert.match(r.error, /Could not reach OpenRouter/);
});
test("an unreadable or wrongly shaped body is a 502", async () => {
  const notJson = { ok: true, status: 200, json: async () => { throw new SyntaxError(`Unexpected ${KEY}`); } };
  for (const reply of [notJson, json(null), json({}), json({ data: "x" }), json([])]) {
    const r = await fetchByokModels("anthropic", KEY, { fetchImpl: mockFetch(reply) });
    assert.deepEqual([r.ok, r.status], [false, 502]);
    assert.ok(!r.error.includes(KEY));
  }
});
test("a provider that does not answer within the timeout is a 502", async () => {
  const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
  const t0 = Date.now();
  const r = await fetchByokModels("openai", KEY, { fetchImpl: hang, timeoutMs: 30 });
  assert.deepEqual([r.ok, r.status], [false, 502]);
  assert.match(r.error, /did not answer/);
  assert.ok(Date.now() - t0 < 2000);
});
test("the default timeout is 10 seconds", async () => {
  let ms = 0;
  const realTimeout = AbortSignal.timeout;
  AbortSignal.timeout = (n) => ((ms = n), realTimeout.call(AbortSignal, n));
  try {
    await fetchByokModels("openai", KEY, { fetchImpl: mockFetch(json({ data: [] })) });
  } finally {
    AbortSignal.timeout = realTimeout;
  }
  assert.equal(ms, 10_000);
});
test("no result of any path contains the key", async () => {
  const replies = [json({ data: [{ id: "gpt-4o" }] }), json({}, 401), json({}, 500), json({ data: 1 })];
  for (const provider of ["anthropic", "openai", "gemini", "openrouter"]) {
    for (const reply of replies) {
      const r = await fetchByokModels(provider, KEY, { fetchImpl: mockFetch(reply) });
      assert.ok(!JSON.stringify(r).includes(KEY));
    }
  }
});
