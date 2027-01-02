// Bring Your Own Key (BYOK) request validation and safe error wording. Plain ESM: used by the server and the browser.
// The API key is read ONLY from a request header. It is never read from a URL, never stored, never logged.
import { BYOK_PRICING } from "./cost.mjs";
export const BYOK_PROVIDERS = Object.freeze(["anthropic", "openai", "gemini", "openrouter"]);
export const BYOK_PROVIDER_LABELS = Object.freeze({
  anthropic: "Anthropic",
  openai: "OpenAI",
  gemini: "Google Gemini",
  openrouter: "OpenRouter",
});
export const BYOK_HEADERS = Object.freeze({
  provider: "x-byok-provider",
  model: "x-byok-model",
  apiKey: "x-byok-api-key",
});
/**
 * Curated model IDs offered first in the UI, in display order. Each has an exact USD rate in
 * BYOK_PRICING. Any other ID matching MODEL_ID_RE may be chosen or typed instead (it runs unpriced).
 */
export const BYOK_MODEL_PRESETS = Object.freeze(
  Object.fromEntries(BYOK_PROVIDERS.map((p) => [p, Object.freeze(Object.keys(BYOK_PRICING[p]))]))
);
export const MAX_MODEL_ID_CHARS = 120;
export const MODEL_ID_RE = /^[a-zA-Z0-9._:/-]{1,120}$/;
export const MAX_API_KEY_CHARS = 512;
/** True for "anthropic", "openai", "gemini" or "openrouter" only. */
export function isByokProvider(value) {
  return typeof value === "string" && BYOK_PROVIDERS.includes(value);
}
/** The trimmed model ID when it is valid, else null. */
export function parseModelId(value) {
  if (typeof value !== "string") return null;
  const id = value.trim();
  return MODEL_ID_RE.test(id) ? id : null;
}
const fail = (error) => ({ ok: false, status: 400, error });
/**
 * Reads BYOK settings from request headers (anything with `.get(name)`; a Headers object works).
 * - No BYOK header at all: { ok: true, byok: null }, the hosted path.
 * - Any BYOK header present: all three must be valid, else { ok: false, status: 400, error }.
 * Error messages never contain the key.
 */
export function validateByokRequest(headers) {
  const rawProvider = headers.get(BYOK_HEADERS.provider);
  const rawModel = headers.get(BYOK_HEADERS.model);
  const rawKey = headers.get(BYOK_HEADERS.apiKey);
  if (rawProvider === null && rawModel === null && rawKey === null) return { ok: true, byok: null };
  const provider = rawProvider === null ? "" : rawProvider.trim();
  if (!isByokProvider(provider)) return fail(`${BYOK_HEADERS.provider} must be "anthropic", "openai", "gemini" or "openrouter"`);
  const modelId = parseModelId(rawModel);
  if (!modelId) return fail(`${BYOK_HEADERS.model} must be a model ID of 1 to 120 letters, digits or . _ : / -`);
  const apiKey = rawKey === null ? "" : rawKey.trim();
  if (!apiKey) return fail(`${BYOK_HEADERS.apiKey} is required in BYOK mode`);
  if (apiKey.length > MAX_API_KEY_CHARS) return fail(`${BYOK_HEADERS.apiKey} is too long`);
  return { ok: true, byok: { provider, modelId, apiKey } };
}
// Models that reject non-default sampling parameters (a request with `temperature` fails with HTTP 400):
// Anthropic major version 5 (claude-sonnet-5-5, claude-5-opus) and OpenAI gpt-5, gpt-6 and the o1, o3 and o4 reasoning models.
const NO_SAMPLING_RE = Object.freeze({
  anthropic: /^claude-(?:[a-z]+-)?5(?:[-.]|$)/,
  openai: /^(?:gpt-[56]|o1|o3|o4)(?:[-.:]|$)/,
});
/** False when the model ID is known to reject a non-default `temperature`, so the call must omit it. */
export function acceptsSamplingParams(provider, modelId) {
  let vendor = provider;
  let id = String(modelId).trim().toLowerCase();
  // OpenRouter IDs are "vendor/model": apply the rule of the vendor that serves the model.
  if (provider === "openrouter") {
    const slash = id.indexOf("/");
    if (slash < 0) return true;
    vendor = id.slice(0, slash);
    id = id.slice(slash + 1);
  }
  const re = NO_SAMPLING_RE[vendor];
  return !(re && re.test(id));
}
/** Message for a provider that does not know the model (HTTP 404). */
export function modelNotFoundMessage(provider, modelId) {
  return `${BYOK_PROVIDER_LABELS[provider]} does not recognize model "${modelId}". Check the model ID and try again.`;
}
/** Plain message for a provider that refused the key (HTTP 401 or 403). */
export function rejectedKeyMessage(provider) {
  return `Your API key was rejected by ${BYOK_PROVIDER_LABELS[provider]}. Check the key and try again.`;
}
/**
 * A fixed, key-free description of a provider HTTP error. Provider error bodies can echo the key
 * (OpenAI quotes part of it), so their text is never passed on.
 */
export function describeProviderError(provider, modelId, statusCode, detail) {
  const label = BYOK_PROVIDER_LABELS[provider];
  if (statusCode === 401 || statusCode === 403) return rejectedKeyMessage(provider);
  if (statusCode === 404) return modelNotFoundMessage(provider, modelId);
  if (statusCode === 429) return `${label} rate limit reached. Wait a moment and try again.`;
  if (typeof statusCode === "number" && statusCode >= 500) {
    return `${label} had a server error (HTTP ${statusCode}). Try again later.`;
  }
  const code = typeof statusCode === "number" ? ` (HTTP ${statusCode})` : "";
  if (statusCode === 400 && detail) return `${label} rejected the request${code}: ${detail}`;
  return `${label} rejected the request${code}. Check the model ID and your ${label} account.`;
}
export const MAX_PROVIDER_DETAIL_CHARS = 200;
/**
 * The provider's own `error.message` from an HTTP error body, made safe to show: any part of the API key
 * is removed, control characters and runs of whitespace are collapsed, and the text is cut to 200
 * characters. Returns "" when the body has no string message. Nothing else from the body is kept.
 */
export function extractProviderMessage(responseBody, apiKey) {
  let message;
  try {
    const body = typeof responseBody === "string" ? JSON.parse(responseBody) : responseBody;
    message = body?.error?.message ?? body?.message;
  } catch {
    return "";
  }
  if (typeof message !== "string") return "";
  let text = redactSecret(message, apiKey);
  // Providers can echo a masked key (for example "sk-proj-****abcd"), so remove its recognizable pieces too.
  if (apiKey.length >= 12) {
    text = redactSecret(redactSecret(text, apiKey.slice(0, 8)), apiKey.slice(-6));
  }
  text = text.replace(/\b(?:sk|key|api)[-_][A-Za-z0-9_*.\u2022-]{6,}/gi, "[redacted]");
  text = text.replace(/\bAIza[A-Za-z0-9_-]{8,}/g, "[redacted]"); // Google API keys
  return text
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_PROVIDER_DETAIL_CHARS);
}
/**
 * Drops assistant text parts that are only whitespace. Anthropic rejects them with HTTP 400
 * ("text content blocks must contain non-whitespace text"), and the SDK removes only empty ones.
 * Reasoning models often emit "\n\n" before a tool call. Messages left with no content are removed.
 */
export function dropBlankAssistantText(prompt) {
  return prompt.flatMap((message) => {
    if (message.role !== "assistant" || !Array.isArray(message.content)) return [message];
    const content = message.content.filter((part) => part.type !== "text" || part.text.trim() !== "");
    if (content.length === message.content.length) return [message];
    return content.length > 0 ? [{ ...message, content }] : [];
  });
}
/** Removes every occurrence of a secret from text. */
export function redactSecret(text, secret) {
  return secret && typeof text === "string" ? text.split(secret).join("[redacted]") : text;
}
/**
 * Redacts the secret from an error's message. Some errors have a read-only message (a timeout DOMException has a
 * getter and no setter), and assigning to it throws. For those, a new Error with the redacted message and the
 * original name is returned instead. Other values are returned unchanged.
 */
export function redactErrorMessage(err, secret) {
  if (!(err instanceof Error)) return err;
  const redacted = redactSecret(err.message, secret);
  let desc;
  for (let o = err; o && !desc; o = Object.getPrototypeOf(o)) desc = Object.getOwnPropertyDescriptor(o, "message");
  const assignable = !desc || desc.writable === true || typeof desc.set === "function";
  if (assignable) {
    err.message = redacted;
    return err;
  }
  const fresh = new Error(redacted);
  fresh.name = err.name;
  return fresh;
}

const THINKING_PART_TYPES = new Set(["reasoning", "thinking", "redacted_thinking"]);
const systemText = (prompt) =>
  prompt
    .filter((m) => m.role === "system")
    .map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content)))
    .join("\n");
/**
 * Guards signed thinking blocks across a multi-step tool loop. Anthropic binds each thinking block to
 * the conversation prefix it was generated under (system prompt first). When the system prompt changes
 * between steps, as /api/answer does to tell the model to stop fetching, every earlier signature is
 * invalid and the next request fails with HTTP 400 ("Invalid 'signature' in 'thinking' block").
 *
 * Returns a function that takes the prompt of each request, in order, and returns it with the
 * reasoning parts removed from the assistant messages that were written before the system prompt
 * changed. Tool calls, text and every other part stay. Thinking from steps after the change is kept,
 * because those blocks were bound to the new prefix. A request with fewer assistant messages than the
 * one before it starts a new conversation and resets the guard. The input is never mutated.
 */
export function createThinkingGuard() {
  let lastSystem = null;
  let lastAssistants = 0;
  let staleCount = 0; // how many leading assistant messages carry signatures from an older prefix
  return (prompt) => {
    const system = systemText(prompt);
    const assistants = prompt.filter((m) => m.role === "assistant").length;
    if (lastSystem === null || assistants === 0 || assistants < lastAssistants) staleCount = 0;
    else if (system !== lastSystem) staleCount = assistants;
    lastSystem = system;
    lastAssistants = assistants;
    if (staleCount === 0) return prompt;
    let seen = 0;
    return prompt.flatMap((message) => {
      if (message.role !== "assistant") return [message];
      if (seen++ >= staleCount || !Array.isArray(message.content)) return [message];
      const content = message.content.filter((part) => !THINKING_PART_TYPES.has(part.type));
      if (content.length === message.content.length) return [message];
      return content.length > 0 ? [{ ...message, content }] : [];
    });
  };
}
