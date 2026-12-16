import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  // The Amplify backend URL and publishable key are meant for browser code (row level security
  // protects the data). Both are inlined at build; when there is no backend they are empty and
  // the app runs without accounts.
  env: {
    AMPLIFY_BACKEND_URL: process.env.AMPLIFY_BACKEND_URL ?? "",
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? "",
  },
};
export default nextConfig;
