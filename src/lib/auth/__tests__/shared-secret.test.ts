import { afterEach, describe, expect, it, vi } from "vitest";
import { isCronRequest, matchesSecret } from "@/lib/auth/shared-secret";

afterEach(() => vi.unstubAllEnvs());

const request = (authorization?: string) =>
  new Request("https://x.test/api/cron/job", { headers: authorization ? { authorization } : {} });

describe("shared secrets", () => {
  it("matches only the exact value", () => {
    expect(matchesSecret("abc", "abc")).toBe(true);
    expect(matchesSecret("abcd", "abc")).toBe(false);
    expect(matchesSecret("", "")).toBe(false);
    expect(matchesSecret(null, "abc")).toBe(false);
  });

  it("rejects every cron call when the secret isn't configured", () => {
    vi.stubEnv("CRON_SECRET", "");
    expect(isCronRequest(request("Bearer "))).toBe(false);
    expect(isCronRequest(request("Bearer undefined"))).toBe(false);
  });

  it("accepts the scheduled handler's header", () => {
    vi.stubEnv("CRON_SECRET", "s3cret");
    expect(isCronRequest(request("Bearer s3cret"))).toBe(true);
    expect(isCronRequest(request("s3cret"))).toBe(false);
    expect(isCronRequest(request())).toBe(false);
  });
});
