import path from "node:path";
import type { NextConfig } from "next";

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
