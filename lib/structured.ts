// Server-side only. Structured model calls with schema validation and bad-output logging.
import { generateText, NoObjectGeneratedError, Output, type LanguageModel } from "ai";
import type { z } from "zod";
import { getModel, type UsageMeter } from "@/lib/bedrock";

/** Logs a bad model reply as one JSON line so it can be found in the runtime logs. */
export function logBadOutput(label: string, reason: string, raw: string | undefined, extra?: object): void {
  console.error(
    JSON.stringify({
      tag: "bad-model-output",
      label,
      reason: reason.slice(0, 500),
      raw: (raw ?? "").slice(0, 4000),
      rawLength: raw?.length ?? 0,
      ...extra,
    })
  );
}

/** Pulls the outermost JSON object out of free text, for replies that wrap JSON in prose or fences. */
function lenientObject(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

/**
 * One structured call: the model is given the schema, and the reply is validated against it.
 * If the reply does not validate, the raw text is logged. A lenient re-parse of that text
 * against the same schema is tried before giving up, so a reply with stray prose still counts.
 * Throws on a reply that cannot be used.
 */
export async function generateStructured<S extends z.ZodType>(opts: {
  label: string;
  schema: S;
  system: string;
  prompt: string;
  maxOutputTokens: number;
  temperature: number | undefined; // undefined omits it, for models that reject sampling parameters
  timeoutMs: number;
  /** Receives the real token usage of this call, also when the reply is rejected. */
  meter?: UsageMeter;
  modelId?: string;
  /** A ready model (for example a BYOK one). Takes precedence over modelId. */
  model?: LanguageModel;
  /** Aborts the call early (for example a route-wide deadline). Combined with the per-call timeout. */
  abortSignal?: AbortSignal;
}): Promise<z.infer<S>> {
  try {
    const result = await generateText({
      model: opts.model ?? getModel(opts.modelId),
      output: Output.object({ schema: opts.schema }),
      instructions: opts.system,
      prompt: opts.prompt,
      maxOutputTokens: opts.maxOutputTokens,
      temperature: opts.temperature,
      abortSignal: opts.abortSignal ? AbortSignal.any([AbortSignal.timeout(opts.timeoutMs), opts.abortSignal]) : AbortSignal.timeout(opts.timeoutMs),
      timeout: { totalMs: opts.timeoutMs },
    });
    opts.meter?.add(result.totalUsage);
    return result.output as z.infer<S>;
  } catch (err) {
    if (NoObjectGeneratedError.isInstance(err)) {
      opts.meter?.add(err.usage);
      logBadOutput(opts.label, err.message, err.text, { finishReason: err.finishReason });
      const salvaged = opts.schema.safeParse(lenientObject(err.text ?? ""));
      if (salvaged.success) return salvaged.data;
      throw new Error(`The model reply did not match the expected format (${opts.label})`);
    }
    throw err;
  }
}

export const isThrottle = (err: unknown): boolean =>
  /too many requests|throttl|rate exceeded|rate limit/i.test((err as Error)?.message ?? "");

export const isTimeout = (err: unknown): boolean =>
  (err as Error)?.name === "TimeoutError" || /abort|timeout|timed out/i.test((err as Error)?.message ?? "");
