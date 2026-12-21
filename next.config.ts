import path from "node:path";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";
import type { NextConfig } from "next";

// Gives `next dev` a local simulation of the R2 binding in wrangler.jsonc.
if (process.env.NODE_ENV === "development") void initOpenNextCloudflareForDev();

const nextConfig: NextConfig = {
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
