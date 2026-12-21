import path from "node:path";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import type { NextConfig } from "next";

// Gives `next dev` a local simulation of the R2 binding in wrangler.jsonc.
if (process.env.NODE_ENV === "development") void initOpenNextCloudflareForDev();

const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=31536000" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // No script-src yet: Next's inline bootstrap scripts would need a nonce,
  // which rules out the static prerendering this app relies on.
  {
    key: "Content-Security-Policy",
    value: "base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Stored files set their own, stricter headers (src/lib/files/bucket.ts).
  headers: async () => [{ source: "/((?!api/files).*)", headers: securityHeaders }],
  turbopack: {
    // Pin the workspace root to this project - unrelated lockfiles in
    // parent directories were making Next.js guess wrong.
    root: path.join(__dirname),
    resolveAlias: {
      // Server-rendering client components would otherwise load the Firestore
      // SDK's Node build, which uses gRPC + protobufjs. protobufjs generates
      // code with `new Function`, which Cloudflare Workers forbids, so every
      // page 500s. The browser build (fetch/WebChannel) loads fine there.
      "@firebase/firestore": "./node_modules/@firebase/firestore/dist/index.esm.js",
    },
  },
};

export default nextConfig;
