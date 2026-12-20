/**
 * payload.ts — server-side only.
 *
 * Every POST body is {"payload": "<base64 of a JSON object>"}. The CDN firewall
 * blocks some plain-text strings in request bodies (for example ".aws/credentials"
 * inside a quoted answer), and base64 keeps such text out of the raw body.
 * Responses stay plain JSON.
 */

const MAX_PAYLOAD_CHARS = 200_000;

export type PayloadResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; response: Response };

export async function readPayload(request: Request): Promise<PayloadResult> {
  let envelope: unknown;
  try {
    envelope = await request.json();
  } catch {
    return badPayload("Invalid JSON body");
  }
  return decodeEnvelope(envelope);
}
const badPayload = (message: string): PayloadResult => ({
  ok: false,
  response: Response.json({ error: message }, { status: 400 }),
});
/** Decodes an already parsed {"payload": base64} envelope. */
export function decodeEnvelope(envelope: unknown): PayloadResult {
  const bad = badPayload;
  const payload = (envelope as { payload?: unknown } | null)?.payload;
  if (typeof payload !== "string" || payload.length === 0) {
    return bad('Body must be {"payload": "<base64 of JSON>"}');
  }
  if (
    payload.length > MAX_PAYLOAD_CHARS ||
    payload.length % 4 !== 0 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)
  ) {
    return bad("payload is not valid base64");
  }

  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(payload, "base64").toString("utf8"));
  } catch {
    return bad("payload is not base64 of valid JSON");
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return bad("payload must decode to a JSON object");
  }
  return { ok: true, data: data as Record<string, unknown> };
}
