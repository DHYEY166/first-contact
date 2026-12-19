import { isByokProvider, parseModelId } from "@/lib/byok.mjs";
import { resolveCuratedModel } from "@/lib/cost.mjs";
import { readPayload } from "@/lib/payload";
import { newRunId, RUN_ID_RE } from "@/lib/saved-run";
import type { SuiteStoredItem } from "@/lib/saved-suite";
import { userBackend } from "@/lib/suite-server";
import { MAX_SUITE_URLS, MIN_SUITE_URLS } from "@/lib/suite.mjs";

const NO_STORE = { "Cache-Control": "no-store" };
const MAX_NAME_CHARS = 120;
const MAX_ERROR_CHARS = 300;
const bad = (error: string, status = 400) => Response.json({ error }, { status, headers: NO_STORE });
const signInRequired = () => bad("Sign in to use Docs Suites.", 401);

/** A curated model key, or "provider/modelId" for a bring-your-own-key run. Never a key. */
function validAgentModel(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (resolveCuratedModel(value)) return true;
  const slash = value.indexOf("/");
  return slash > 0 && isByokProvider(value.slice(0, slash)) && parseModelId(value.slice(slash + 1)) !== null;
}

function parseItem(raw: unknown): SuiteStoredItem | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { url, runId, status, error } = raw as Record<string, unknown>;
  if (typeof url !== "string" || url.length > 2048 || !/^https?:\/\//i.test(url)) return null;
  try {
    new URL(url);
  } catch {
    return null;
  }
  if (status === "ok") {
    return typeof runId === "string" && RUN_ID_RE.test(runId) ? { url, runId, status, error: null } : null;
  }
  if (status === "error") {
    return {
      url,
      runId: null,
      status,
      error: (typeof error === "string" ? error.trim() : "").slice(0, MAX_ERROR_CHARS) || "Failed",
    };
  }
  return null;
}

// Saves a finished suite. Every succeeded runId must be one of the caller's own saved runs.
export async function POST(request: Request): Promise<Response> {
  const user = await userBackend(request);
  if (!user) return signInRequired();
  const payload = await readPayload(request);
  if (!payload.ok) return payload.response;
  const { name: rawName, agentModel, items: rawItems } = payload.data;

  const name = typeof rawName === "string" ? rawName.trim() : "";
  if (!name || name.length > MAX_NAME_CHARS) return bad(`name must be 1 to ${MAX_NAME_CHARS} characters`);
  if (!validAgentModel(agentModel)) return bad("Unknown agentModel");
  if (!Array.isArray(rawItems) || rawItems.length < MIN_SUITE_URLS || rawItems.length > MAX_SUITE_URLS) {
    return bad(`items must hold ${MIN_SUITE_URLS} to ${MAX_SUITE_URLS} entries`);
  }
  const items: SuiteStoredItem[] = [];
  for (const raw of rawItems) {
    const item = parseItem(raw);
    if (!item) return bad("Each item needs a valid url, a status of ok or error, and a runId when ok");
    items.push(item);
  }
  const runIds = items.flatMap((i) => (i.runId ? [i.runId] : []));
  if (runIds.length === 0) return bad("At least one URL must have succeeded");
  if (new Set(runIds).size !== runIds.length) return bad("Each succeeded URL needs its own run");

  try {
    // RLS limits runs to the caller's own rows; the explicit owner filter makes the intent plain.
    const { data: owned, error: readError } = await user.backend
      .from("runs")
      .select("id")
      .eq("owner_id", user.userId)
      .in("id", runIds);
    if (readError) return bad("Could not verify your runs right now. Try again.", 503);
    if ((owned ?? []).length !== runIds.length) return bad("Every succeeded run must be one of your saved runs", 403);

    const id = newRunId();
    const { error: insertError } = await user.backend
      .from("suites")
      .insert({ id, owner_id: user.userId, name, agent_model: agentModel, items });
    if (insertError) return bad("Could not save the suite right now. Try again.", 503);
    return Response.json({ id }, { status: 201, headers: NO_STORE });
  } catch {
    return bad("Could not save the suite right now. Try again.", 503);
  }
}

// The signed-in user's suites, newest first.
export async function GET(request: Request): Promise<Response> {
  const user = await userBackend(request);
  if (!user) return signInRequired();
  try {
    const { data, error } = await user.backend
      .from("suites")
      .select("id, name, agent_model, items, created_at")
      .eq("owner_id", user.userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) return bad("Could not load your suites right now. Try again.", 503);
    return Response.json({ suites: data ?? [] }, { headers: NO_STORE });
  } catch {
    return bad("Could not load your suites right now. Try again.", 503);
  }
}
