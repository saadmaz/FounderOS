import { beforeAll, describe, expect, it } from "vitest";
import { createDownloadPath, verifyDownloadParams } from "@/lib/files/links";

const NOW = 1_800_000_000_000;
const paramsOf = (path: string) => new URL(path, "https://x.test").searchParams;

beforeAll(() => {
  process.env.FILE_LINK_SECRET = "test-secret";
});

describe("signed download links", () => {
  const link = () => paramsOf(createDownloadPath("workspaces/w/documents/a.pdf", "Contract é.pdf", NOW));

  it("accepts an untouched link", () => {
    expect(verifyDownloadParams(link(), NOW + 60_000)).toEqual({
      key: "workspaces/w/documents/a.pdf",
      name: "Contract é.pdf",
    });
  });

  it("rejects an expired link", () => {
    expect(verifyDownloadParams(link(), NOW + 6 * 60_000)).toBeNull();
  });

  it.each([
    ["key", "workspaces/other/documents/a.pdf"],
    ["name", "evil.html"],
    ["expires", String(NOW * 2)],
    ["signature", "00"],
    ["signature", ""],
  ])("rejects a changed %s", (field, value) => {
    const params = link();
    params.set(field, value);
    expect(verifyDownloadParams(params, NOW)).toBeNull();
  });
});
