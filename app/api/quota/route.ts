import { peekHostedQuota } from "@/lib/quota-server";
// Read-only: reports today's hosted quota for this caller from the shared counter and never consumes it.
// When the counter cannot be read, the answer is the same 503 as a refused hosted run.
export async function GET(request: Request): Promise<Response> {
  const status = await peekHostedQuota(request);
  if (status instanceof Response) return status;
  const { limit, used, remaining, isSignedIn, resetsAt } = status;
  return Response.json({ limit, used, remaining, isSignedIn, resetsAt }, { headers: { "Cache-Control": "no-store" } });
}
