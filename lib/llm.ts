// Server-side only — never import from client components.
// Picks the language model for one request: hosted AWS Bedrock by default, or the caller's own
// Anthropic / OpenAI / Google Gemini / OpenRouter key (BYOK) when the x-byok-* headers are present.
import { APICallError, wrapLanguageModel, type LanguageModel } from "ai";
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import {
  acceptsSamplingParams,
  createThinkingGuard,
  describeProviderError,
  dropBlankAssistantText,
  extractProviderMessage,
  modelNotFoundMessage,
  redactErrorMessage,
  rejectedKeyMessage,
  validateByokRequest,
  type ByokConfig,
  type ByokInfo,
} from "@/lib/byok.mjs";
import { COMPAT_BASE_URLS, OPENROUTER_TITLE } from "@/lib/byok-models.mjs";
import { getModel, model as defaultModel } from "@/lib/bedrock";

/** The provider refused the caller's key (HTTP 401 or 403). Routes answer this with HTTP 401. */
export class ByokAuthError extends Error {
  constructor(provider: ByokConfig["provider"]) {
    super(rejectedKeyMessage(provider));
    this.name = "ByokAuthError";
  }
}

/** The model does not exist for the caller's account (HTTP 404). Routes answer HTTP 400 and do not retry. */
export class ByokModelNotFoundError extends Error {
  constructor(provider: ByokConfig["provider"], modelId: string) {
    super(modelNotFoundMessage(provider, modelId));
    this.name = "ByokModelNotFoundError";
  }
}

export interface Llm {
  model: LanguageModel;
  /** The temperature to send: `value` on the hosted path, undefined (omitted) for BYOK models that reject it. */
  temperature(value: number): number | undefined;
  /** Provider and model ID of a BYOK run. Never holds the key. Null on the hosted path. */
  byok: ByokInfo | null;
}

/**
 * Rewrites provider errors before anything else can log or return them. Provider error bodies can
 * echo the API key, so an HTTP error keeps only its status code and gets fixed, key-free text.
 */
function sanitizeError(err: unknown, cfg: ByokConfig): unknown {
  if (APICallError.isInstance(err)) {
    if (err.statusCode === 401 || err.statusCode === 403) return new ByokAuthError(cfg.provider);
    if (err.statusCode === 404) return new ByokModelNotFoundError(cfg.provider, cfg.modelId);
    const detail = err.statusCode === 400 ? extractProviderMessage(err.responseBody, cfg.apiKey) : "";
    // Gemini answers an invalid key with HTTP 400 ("API key not valid"), not 401.
    if (cfg.provider === "gemini" && /api[ _-]?key/i.test(detail)) return new ByokAuthError(cfg.provider);
    return new APICallError({
      message: describeProviderError(
        cfg.provider,
        cfg.modelId,
        err.statusCode,
        // Only an HTTP 400 carries the provider's reason, cleaned of any key text. Other bodies stay hidden.
        err.statusCode === 400 ? detail : undefined
      ),
      url: "",
      requestBodyValues: undefined,
      statusCode: err.statusCode,
      isRetryable: err.isRetryable, // keeps the SDK's retry on 429 and 5xx
    });
  }
  // A read-only message (a timeout DOMException) cannot be assigned: redactErrorMessage returns a new Error then.
  return redactErrorMessage(err, cfg.apiKey);
}

/** A model bound to this one request's key. The provider instance is never cached or shared. */
function createByokModel(cfg: ByokConfig): LanguageModel {
  // Gemini and OpenRouter speak OpenAI-style Chat Completions at their own base URLs, so the OpenAI
  // provider is reused with `.chat` (the Chat Completions API). No new SDK.
  const raw =
    cfg.provider === "anthropic"
      ? createAnthropic({ apiKey: cfg.apiKey })(cfg.modelId)
      : cfg.provider === "gemini"
        ? createOpenAI({ apiKey: cfg.apiKey, baseURL: COMPAT_BASE_URLS.gemini }).chat(cfg.modelId)
        : cfg.provider === "openrouter"
          ? createOpenAI({
              apiKey: cfg.apiKey,
              baseURL: COMPAT_BASE_URLS.openrouter,
              headers: { "X-Title": OPENROUTER_TITLE },
            }).chat(cfg.modelId)
          : createOpenAI({ apiKey: cfg.apiKey })(cfg.modelId);
  // One guard per request and model: it follows the steps of one tool loop (see createThinkingGuard).
  const thinkingGuard = cfg.provider === "anthropic" ? createThinkingGuard() : null;
  return wrapLanguageModel({
    model: raw,
    middleware: {
      specificationVersion: "v4",
      transformParams: async ({ params }) => ({ ...params, prompt: dropBlankAssistantText(thinkingGuard ? thinkingGuard(params.prompt) : params.prompt) }),
      wrapGenerate: async ({ doGenerate }) => {
        try {
          return await doGenerate();
        } catch (err) {
          throw sanitizeError(err, cfg);
        }
      },
      wrapStream: async ({ doStream }) => {
        try {
          return await doStream();
        } catch (err) {
          throw sanitizeError(err, cfg);
        }
      },
    },
  });
}

/**
 * The model for this request. With no BYOK headers it is the hosted Bedrock model:
 * `hostedModelId` when given, else the default model. Invalid BYOK headers give an HTTP 400 response.
 */
export function resolveLlm(
  request: Request,
  hostedModelId?: string
): { ok: true; llm: Llm } | { ok: false; response: Response } {
  const checked = validateByokRequest(request.headers);
  if (!checked.ok) {
    return { ok: false, response: Response.json({ error: checked.error }, { status: checked.status }) };
  }
  if (!checked.byok) {
    return { ok: true, llm: { model: hostedModelId ? getModel(hostedModelId) : defaultModel, byok: null, temperature: (v) => v } };
  }
  const { provider, modelId } = checked.byok;
  const sampling = acceptsSamplingParams(provider, modelId);
  return {
    ok: true,
    llm: {
      model: createByokModel(checked.byok),
      byok: { provider, modelId },
      temperature: (v) => (sampling ? v : undefined),
    },
  };
}

/**
 * A response for errors that no retry can fix: HTTP 401 for a rejected key, HTTP 400 for an unknown
 * model. Null for any other error.
 */
export function byokFatalResponse(err: unknown): Response | null {
  if (err instanceof ByokAuthError) return Response.json({ error: err.message }, { status: 401 });
  if (err instanceof ByokModelNotFoundError) return Response.json({ error: err.message }, { status: 400 });
  return null;
}
