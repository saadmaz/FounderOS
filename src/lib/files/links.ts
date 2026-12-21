/**
 * Short-lived signed download links. A browser tab can't send our
 * Authorization header, so an authorized caller trades it for a link that is
 * only good for one file, for a few minutes.
 */
import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

const LINK_TTL_MS = 5 * 60_000;

function sign(key: string, name: string, expires: string): Buffer {
  const secret = process.env.FILE_LINK_SECRET;
  if (!secret) throw new Error("FILE_LINK_SECRET is not set");
  return createHmac("sha256", secret).update(JSON.stringify([key, name, expires])).digest();
}

export function createDownloadPath(key: string, name: string, now = Date.now()): string {
  const expires = String(now + LINK_TTL_MS);
  const params = new URLSearchParams({ key, name, expires, signature: sign(key, name, expires).toString("hex") });
  return `/api/files/download?${params}`;
}

/** The file a link grants, or null if it was altered or has expired. */
export function verifyDownloadParams(params: URLSearchParams, now = Date.now()): { key: string; name: string } | null {
  const key = params.get("key");
  const name = params.get("name");
  const expires = params.get("expires");
  const signature = params.get("signature");
  if (!key || name === null || !expires || !signature) return null;
  const expected = sign(key, name, expires);
  const given = Buffer.from(signature, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return Number(expires) > now ? { key, name } : null;
}
