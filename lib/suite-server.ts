// Server-side only. Who is signed in, and a Data API client that acts as that user, so row level
// security (not this code) decides what they can read and write.
import { createServerAuth } from "@aws-amplifygen3/auth-js/server";
import { createClient, type BackendClient } from "@aws-amplifygen3/backend-client-js";
const AUTH_TIMEOUT_MS = 3_000;
export interface UserBackend {
  userId: string;
  backend: BackendClient;
}
/** The signed-in user and a client carrying their token, or null when signed out or the backend is unreachable. */
export async function userBackend(request: Request): Promise<UserBackend | null> {
  const url = process.env.AMPLIFY_BACKEND_URL ?? "";
  const publishableKey = process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? "";
  if (!url || !publishableKey || !request.headers.get("cookie")) return null;
  try {
    const auth = createServerAuth({
      baseUrl: `${url.replace(/\/+$/, "")}/auth`,
      publishableKey,
      cookies: request,
      fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(AUTH_TIMEOUT_MS) }),
    });
    const { data } = await auth.getSession();
    const token = data.session?.access_token;
    const userId = data.session?.user?.id;
    if (!token || !userId) return null;
    return { userId, backend: createClient(url, publishableKey, { webTokenProvider: () => token }) };
  } catch {
    return null;
  }
}
