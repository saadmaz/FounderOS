import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// No ISR/revalidate anywhere in the app, so prerendered pages are served
// straight from Workers static assets - no cache bucket needed.
export default {
  ...defineCloudflareConfig({
    incrementalCache: staticAssetsIncrementalCache,
    enableCacheInterception: true,
  }),
  // `npm run build` is the OpenNext build (so Cloudflare's default build
  // command produces the Worker); OpenNext itself runs plain `next build`
  // here instead of `npm run build`, which would recurse.
  buildCommand: "npx next build",
};
