/** Bindings from wrangler.jsonc that app code uses, merged into the
 * CloudflareEnv that @opennextjs/cloudflare declares. Only the slice of the
 * R2 API we call is typed, so the full workers-types package (whose globals
 * clash with the DOM lib) isn't needed. */
interface FileBucketObject {
  body: ReadableStream<Uint8Array>;
  size: number;
  httpEtag: string;
  httpMetadata?: { contentType?: string };
}

interface FileBucket {
  get(key: string): Promise<FileBucketObject | null>;
  put(
    key: string,
    value: ArrayBuffer,
    options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
}

interface CloudflareEnv {
  FILES?: FileBucket;
}
