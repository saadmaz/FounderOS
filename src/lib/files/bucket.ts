import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { canDisplayInline, normalizeContentType } from "./keys";

/** The R2 bucket bound as FILES in wrangler.jsonc. A binding, so there are no
 * storage credentials to configure, leak or rotate. */
export function getFileBucket(): FileBucket {
  const bucket = getCloudflareContext().env.FILES;
  if (!bucket) throw new Error("The FILES R2 binding is missing - see wrangler.jsonc");
  return bucket;
}

/** Documents are often renamed without their extension; put it back so the
 * saved file still opens. */
function downloadName(name: string, key: string): string {
  const ext = key.match(/\.[a-z0-9]+$/)?.[0];
  return ext && !name.toLowerCase().endsWith(ext) ? `${name}${ext}` : name;
}

/** RFC 6266: an ASCII fallback plus the real name for modern browsers. */
export function contentDisposition(contentType: string, name: string, key: string): string {
  const full = downloadName(name, key).replace(/[\r\n]/g, " ");
  const ascii = full.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const encoded = encodeURIComponent(full.toWellFormed()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${canDisplayInline(contentType) ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export function fileResponse(object: FileBucketObject, headers: Record<string, string>): Response {
  return new Response(object.body, {
    headers: {
      "Content-Type": normalizeContentType(object.httpMetadata?.contentType),
      "Content-Length": String(object.size),
      ETag: object.httpEtag,
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });
}
