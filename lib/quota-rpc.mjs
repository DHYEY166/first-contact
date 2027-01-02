// The database calls of the shared hosted quota, made as service_role: a SigV4-signed request from server code,
// with NO publishable key. Plain .mjs with createClient and the credential provider injected, so node:test can
// check that the signed path is used. Server-only: never import this from browser code.
//
// The counter functions are executable by service_role only (migrations/20270102073923_hosted_quota_server_only.sql),
// so a call with the publishable key (anon) is refused. Deployed code signs as the environment role
// (amplifygen3:Connect, allowed by the default scoped mode) for AWS_REGION; the local stack signs with placeholder
// credentials and needs none.
/**
 * @param {{
 *   url: string | undefined,
 *   createClient: (url: string, options: { awsCredentialsProvider: unknown }) => { rpc: (fn: string, args: Record<string, unknown>) => any },
 *   credentials: () => unknown,
 * }} o
 * @returns {(fn: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<{ data: unknown, error: unknown }>}
 */
export function createSignedRpc({ url, createClient, credentials }) {
  /** @type {{ rpc: (fn: string, args: Record<string, unknown>) => any } | null} */
  let client = null;
  return async (fn, args, signal) => {
    if (!url) return { data: null, error: { message: "AMPLIFY_BACKEND_URL is not set" } };
    if (!client) {
      try {
        // Two arguments: the URL and the signer. No key is passed, so the request is service_role, never anon.
        client = createClient(url, { awsCredentialsProvider: credentials() });
      } catch (err) {
        return { data: null, error: { message: `signed client: ${/** @type {Error} */ (err)?.message ?? err}` } };
      }
    }
    const query = client.rpc(fn, args);
    return await (typeof query?.abortSignal === "function" ? query.abortSignal(signal) : query);
  };
}
