import { identify, quotaStore } from "@/lib/quota-server";

// Read-only: reports today's hosted quota for this caller and never consumes it.
export async function GET(request: Request): Promise<Response> {
  const identity = await identify(request);
  const { limit, used, remaining, isSignedIn, resetsAt } = quotaStore.peek(identity);
  return Response.json(
    { limit, used, remaining, isSignedIn, resetsAt },
    { headers: { "Cache-Control": "no-store" } }
  );
}
