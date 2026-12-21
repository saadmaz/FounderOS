import { describe, expect, it } from "vitest";
import { buildFileKey, canDisplayInline, isAllowedContentType, normalizeContentType, parseFileKey } from "@/lib/files/keys";

describe("file keys", () => {
  it("round-trips a generated key", () => {
    const key = buildFileKey("ws1", "receipts", "Invoice March.PDF");
    expect(key).toMatch(/^workspaces\/ws1\/receipts\/[0-9a-f-]{36}\.pdf$/);
    expect(parseFileKey(key)).toEqual({ workspaceId: "ws1", kind: "receipts" });
  });

  it("never lets the file name shape the path", () => {
    expect(buildFileKey("ws1", "documents", "../../ws2/x")).toMatch(/^workspaces\/ws1\/documents\/[0-9a-f-]{36}$/);
  });

  it.each([
    "workspaces/ws1/secrets/abc.pdf",
    "workspaces/ws1/logos/../documents/abc.pdf",
    "workspaces/ws1/documents/a/b.pdf",
    "/workspaces/ws1/documents/abc.pdf",
    "workspaces/ws1/documents/abc.pdf\n",
    "",
  ])("rejects %j", (key) => expect(parseFileKey(key)).toBeNull());
});

describe("content types", () => {
  it("normalizes parameters and rejects malformed values", () => {
    expect(normalizeContentType("Text/Plain; charset=utf-8")).toBe("text/plain");
    expect(normalizeContentType("nonsense")).toBe("application/octet-stream");
    expect(normalizeContentType(null)).toBe("application/octet-stream");
  });

  it("only shows script-free types inline", () => {
    expect(canDisplayInline("application/pdf")).toBe(true);
    expect(canDisplayInline("text/html")).toBe(false);
    expect(canDisplayInline("image/svg+xml")).toBe(false);
  });

  it("limits logos and avatars to images", () => {
    expect(isAllowedContentType("logos", "text/html")).toBe(false);
    expect(isAllowedContentType("logos", "image/png")).toBe(true);
    expect(isAllowedContentType("documents", "application/zip")).toBe(true);
  });
});
