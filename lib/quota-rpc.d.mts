export function createSignedRpc(o: {
  url: string | undefined;
  createClient: (url: string, options: { awsCredentialsProvider: unknown }) => { rpc: (fn: string, args: Record<string, unknown>) => unknown };
  credentials: () => unknown;
}): (fn: string, args: Record<string, unknown>, signal: AbortSignal) => Promise<{ data: unknown; error: unknown }>;
