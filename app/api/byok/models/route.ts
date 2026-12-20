import { fetchByokModels, parseModelsRequest } from "@/lib/byok-models.mjs";
import { decodeEnvelope } from "@/lib/payload";
// Lists a provider's live models for the BYOK picker. The key arrives in the POST body, is sent to the
// provider in one request header, and is never stored, logged or returned. Every error text is fixed.
const NO_STORE = { "Cache-Control": "no-store" };
const MAX_BODY_CHARS = 4_000;
const fail = (error: string, status: number) => Response.json({ error }, { status, headers: NO_STORE });
export async function POST(request: Request): Promise<Response> {
  let text: string;
  try {
    text = await request.text();
  } catch {
    return fail("Invalid request body.", 400);
  }
  if (text.length > MAX_BODY_CHARS) return fail("Request body is too large.", 400);
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail("Body must be JSON with provider and apiKey.", 400);
  }
  // The browser wraps bodies as {"payload": base64} like every other route; plain JSON works too.
  if (body && typeof body === "object" && "payload" in body) {
    const decoded = decodeEnvelope(body);
    if (!decoded.ok) return fail("Body must be JSON with provider and apiKey.", 400);
    body = decoded.data;
  }
  const parsed = parseModelsRequest(body);
  if (!parsed.ok) return fail(parsed.error, parsed.status);
  const result = await fetchByokModels(parsed.provider, parsed.apiKey);
  if (!result.ok) return fail(result.error, result.status);
  return Response.json({ models: result.models }, { headers: NO_STORE });
}
