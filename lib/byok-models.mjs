// Live model lists for bring-your-own-key providers. Plain ESM, server use (the key goes out in a header
// of one request and is never stored, logged or returned). Error text here is fixed and key-free.
import { BYOK_PRICING } from "./cost.mjs";
import { BYOK_PROVIDER_LABELS, MAX_API_KEY_CHARS, MODEL_ID_RE, isByokProvider, rejectedKeyMessage } from "./byok.mjs";
export const MODELS_TIMEOUT_MS = 10_000;
export const MAX_MODEL_LABEL_CHARS = 120;
/** OpenAI-compatible chat base URLs (the AI SDK appends /chat/completions). Anthropic uses its own SDK. */
export const COMPAT_BASE_URLS = Object.freeze({
  openai: "https://api.openai.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  openrouter: "https://openrouter.ai/api/v1",
});
export const MODELS_URLS = Object.freeze({
  anthropic: "https://api.anthropic.com/v1/models?limit=1000",
  openai: "https://api.openai.com/v1/models",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai/models",
  openrouter: "https://openrouter.ai/api/v1/models",
});
/** Extra headers a provider wants on every call, beside the credential. */
export const OPENROUTER_TITLE = "First Contact";
/** Request headers for a provider's live models call. The key is used here and nowhere else. */
export function modelsRequestHeaders(provider, apiKey) {
  if (provider === "anthropic") return { "x-api-key": apiKey, "anthropic-version": "2023-06-01", Accept: "application/json" };
  const headers = { Authorization: `Bearer ${apiKey}`, Accept: "application/json" };
  if (provider === "openrouter") headers["X-Title"] = OPENROUTER_TITLE;
  return headers;
}
const OPENAI_KEEP = /^(?:gpt-|o1|o3|o4|chatgpt-)/;
const OPENAI_DROP = /embedding|whisper|tts|dall-e|moderation|realtime|audio|image|transcribe|sora|instruct/;
const GEMINI_DROP = /embedding|imagen|veo|aqa|tts|image/;
const asList = (body) => (body && typeof body === "object" && Array.isArray(body.data) ? body.data : []);
const cleanLabel = (value, fallback) => {
  const text = typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim() : "";
  return (text || fallback).slice(0, MAX_MODEL_LABEL_CHARS);
};
function liveModels(provider, body) {
  const out = [];
  for (const m of asList(body)) {
    if (!m || typeof m !== "object" || typeof m.id !== "string") continue;
    let id = m.id.trim();
    let label = id;
    if (provider === "gemini") {
      id = id.replace(/^models\//, "");
      if (!/^gemini-/.test(id) || GEMINI_DROP.test(id)) continue;
      label = id;
    } else if (provider === "openai") {
      if (!OPENAI_KEEP.test(id) || OPENAI_DROP.test(id)) continue;
    } else if (provider === "openrouter") {
      const arch = m.architecture;
      const outputs = Array.isArray(arch?.output_modalities) ? arch.output_modalities : null;
      const inputs = Array.isArray(arch?.input_modalities) ? arch.input_modalities : null;
      if (outputs && !(outputs.includes("text") && outputs.every((o) => o === "text"))) continue;
      if (inputs && !inputs.includes("text")) continue;
      label = cleanLabel(m.name, id);
    } else if (provider === "anthropic") {
      label = cleanLabel(m.display_name, id);
    }
    if (!MODEL_ID_RE.test(id)) continue; // an ID the run could not use anyway
    out.push({ id, label });
  }
  return out;
}
/**
 * The model list the UI shows: the curated presets first (always, each with its exact-price flag), then
 * the provider's live models that are not presets, sorted by ID. Duplicates are removed.
 * `body` is the parsed JSON of the provider's models response (or undefined for presets only).
 */
export function buildModelList(provider, body) {
  const curated = Object.entries(BYOK_PRICING[provider]).map(([id, p]) => ({
    id,
    label: p.note ? `${p.label} (${p.note})` : p.label,
    curated: true,
  }));
  const seen = new Set(curated.map((m) => m.id));
  const live = [];
  for (const m of liveModels(provider, body)) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    live.push({ id: m.id, label: m.label, curated: false });
  }
  live.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return [...curated, ...live];
}
const fail = (status, error) => ({ ok: false, status, error });
/** Checks the parsed request body of POST /api/byok/models. */
export function parseModelsRequest(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "Body must be a JSON object with provider and apiKey.");
  const { provider, apiKey } = body;
  if (!isByokProvider(typeof provider === "string" ? provider.trim() : provider)) {
    return fail(400, 'provider must be "anthropic", "openai", "gemini" or "openrouter".');
  }
  const key = typeof apiKey === "string" ? apiKey.trim() : "";
  if (!key) return fail(400, "apiKey is required.");
  if (key.length > MAX_API_KEY_CHARS) return fail(400, "apiKey is too long.");
  return { ok: true, provider: provider.trim(), apiKey: key };
}
/**
 * Fetches and parses a provider's live model list. Returns { ok: true, models } or
 * { ok: false, status, error } with status 401 (key rejected), 502 (provider failed, unreachable, timed
 * out or sent something unreadable). The provider's response text and the key never appear in `error`.
 */
export async function fetchByokModels(provider, apiKey, { fetchImpl = fetch, timeoutMs = MODELS_TIMEOUT_MS } = {}) {
  const label = BYOK_PROVIDER_LABELS[provider];
  let resp;
  try {
    resp = await fetchImpl(MODELS_URLS[provider], {
      method: "GET",
      headers: modelsRequestHeaders(provider, apiKey),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (err) {
    const timedOut = err && (err.name === "TimeoutError" || err.name === "AbortError");
    return fail(502, timedOut ? `${label} did not answer within ${Math.round(timeoutMs / 1000)} seconds.` : `Could not reach ${label}.`);
  }
  if (resp.status === 401 || resp.status === 403) return fail(401, rejectedKeyMessage(provider));
  // Gemini answers an invalid key with HTTP 400 (API_KEY_INVALID).
  if (provider === "gemini" && resp.status === 400) return fail(401, rejectedKeyMessage(provider));
  if (!resp.ok) return fail(502, `${label} could not list models (HTTP ${resp.status}).`);
  let body;
  try {
    body = await resp.json();
  } catch {
    return fail(502, `${label} returned a model list that could not be read.`);
  }
  if (!body || typeof body !== "object" || !Array.isArray(body.data)) {
    return fail(502, `${label} returned a model list that could not be read.`);
  }
  return { ok: true, models: buildModelList(provider, body) };
}
