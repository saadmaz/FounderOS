// Cloudflare Worker entry: the OpenNext-built Next.js handler plus a
// scheduled() handler that replaces Vercel Cron. Each cron trigger in
// wrangler.jsonc is forwarded to its existing /api/cron/* route with the
// CRON_SECRET bearer header those routes already check.
// Excluded from tsconfig: .open-next/worker.js only exists after a build.
import { default as handler } from "./.open-next/worker.js";

type Env = { CRON_SECRET?: string; NEXT_PUBLIC_APP_URL?: string };
type ScheduledController = { cron: string };
type ExecutionContext = { waitUntil(promise: Promise<unknown>): void };

const CRON_ROUTES: Record<string, string> = {
  "0 3 * * *": "/api/cron/google-calendar-renew",
  "0 15 * * *": "/api/cron/google-calendar-reconcile",
};

export default {
  fetch: handler.fetch,

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    const path = CRON_ROUTES[controller.cron];
    if (!path) throw new Error(`No route mapped for cron "${controller.cron}"`);
    if (!env.CRON_SECRET) throw new Error("CRON_SECRET is not set");

    const origin = env.NEXT_PUBLIC_APP_URL ?? "https://founder.saadmaz.com";
    const request = new Request(new URL(path, origin), {
      headers: { authorization: `Bearer ${env.CRON_SECRET}` },
    });
    const response: Response = await handler.fetch(request, env, ctx);
    if (!response.ok) {
      throw new Error(`${path} failed: ${response.status} ${await response.text()}`);
    }
  },
};

export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";
