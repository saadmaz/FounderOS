import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

/** Compares a caller-supplied secret to ours without leaking, through
 * response time, how much of it was right. False if ours isn't set. */
export function matchesSecret(given: string | null, expected: string | undefined): boolean {
  if (!given || !expected) return false;
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(given), digest(expected));
}

/** worker.ts's scheduled() handler sends CRON_SECRET as a Bearer header.
 * Everything else calling /api/cron/* is rejected. */
export function isCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  return matchesSecret(request.headers.get("authorization"), secret && `Bearer ${secret}`);
}
