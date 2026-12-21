import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  docs: new Map<string, Record<string, unknown>>(),
  bucket: new Map<string, { bytes: Uint8Array; contentType?: string }>(),
}));

vi.mock("@/lib/firebase/admin", () => ({
  // The bearer token is just the uid here; signature checks are Firebase's.
  getAdminAuth: () => ({
    verifyIdToken: async (token: string) => {
      if (token === "bad") throw new Error("invalid");
      return { uid: token };
    },
  }),
  getAdminFirestore: () => ({
    doc: (path: string) => ({ get: async () => ({ exists: h.docs.has(path), data: () => h.docs.get(path) }) }),
  }),
}));

vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: () => ({
    env: {
      FILES: {
        put: async (key: string, value: ArrayBuffer, o?: { httpMetadata?: { contentType?: string } }) => {
          h.bucket.set(key, { bytes: new Uint8Array(value), contentType: o?.httpMetadata?.contentType });
        },
        get: async (key: string) => {
          const f = h.bucket.get(key);
          return f
            ? {
                body: new Blob([f.bytes as Uint8Array<ArrayBuffer>]).stream(),
                size: f.bytes.length,
                httpEtag: '"etag"',
                httpMetadata: { contentType: f.contentType },
              }
            : null;
        },
        delete: async (key: string) => void h.bucket.delete(key),
      },
    },
  }),
}));

import { DELETE, POST } from "@/app/api/files/route";
import { GET as download } from "@/app/api/files/download/route";
import { POST as link } from "@/app/api/files/link/route";
import { GET as publicFile } from "@/app/api/files/public/[...key]/route";

const ORIGIN = "https://app.test";
const DOC = "workspaces/ws/documents/11111111-1111-1111-1111-111111111111.pdf";
const RECEIPT = "workspaces/ws/receipts/22222222-2222-2222-2222-222222222222.html";
const LOGO = "workspaces/ws/logos/33333333-3333-3333-3333-333333333333.svg";

const auth = (uid?: string): Record<string, string> => (uid ? { authorization: `Bearer ${uid}` } : {});
const json = (uid: string | undefined, method: string, body: unknown) =>
  new Request(`${ORIGIN}/api/files`, { method, headers: auth(uid), body: JSON.stringify(body) });
const upload = (uid: string | undefined, query: Record<string, string>, body: BodyInit, contentType: string) =>
  POST(
    new Request(`${ORIGIN}/api/files?${new URLSearchParams(query)}`, {
      method: "POST",
      headers: { ...auth(uid), "content-type": contentType },
      body,
    })
  );
const docRef = { collection: "documents", recordId: "d1", key: DOC };
const receiptRef = { collection: "expenses", recordId: "e1", key: RECEIPT };

beforeEach(() => {
  process.env.FILE_LINK_SECRET = "test-secret";
  h.docs.clear();
  h.bucket.clear();
  const roles = ["owner", "accountant", "employee", "viewer"];
  for (const role of roles) h.docs.set(`workspaces/ws/members/${role}`, { role });
  h.docs.set("workspaces/ws/members/cofounderA", { role: "cofounder", companyIds: ["A"] });
  h.docs.set("workspaces/ws/members/cofounderB", { role: "cofounder", companyIds: ["B"] });
  h.docs.set("workspaces/other/members/outsider", { role: "owner" });
  h.docs.set("workspaces/ws/documents/d1", { companyId: "A", name: "Contract", key: DOC });
  h.docs.set("workspaces/ws/documents/d2", { name: "No company", key: DOC.replace("1111.pdf", "9999.pdf") });
  h.docs.set("workspaces/ws/expenses/e1", { companyId: "A", receipts: [{ key: RECEIPT, name: "r.html", size: 1 }] });
  const bytes = new TextEncoder().encode("hello");
  h.bucket.set(DOC, { bytes, contentType: "application/pdf" });
  h.bucket.set(RECEIPT, { bytes, contentType: "text/html" });
  h.bucket.set(LOGO, { bytes, contentType: "image/svg+xml" });
});

describe("upload", () => {
  it("stores a file for a member with the right role", async () => {
    const res = await upload("accountant", { workspaceId: "ws", kind: "receipts", name: "a.pdf" }, "data", "application/pdf");
    expect(res.status).toBe(201);
    const { key, url } = await res.json();
    expect(h.bucket.get(key)?.contentType).toBe("application/pdf");
    expect(url).toBeUndefined();
  });

  it("returns a public URL for logos only", async () => {
    const res = await upload("owner", { workspaceId: "ws", kind: "logos", name: "a.png" }, "data", "image/png");
    expect((await res.json()).url).toMatch(/^\/api\/files\/public\/workspaces\/ws\/logos\//);
  });

  it.each([
    [undefined, "documents", "application/pdf", 401],
    ["bad", "documents", "application/pdf", 401],
    ["viewer", "documents", "application/pdf", 403],
    ["employee", "receipts", "application/pdf", 403],
    ["outsider", "documents", "application/pdf", 403],
    ["owner", "logos", "text/html", 415],
    ["owner", "nope", "application/pdf", 400],
  ])("%s uploading %s as %s -> %i", async (uid, kind, type, status) => {
    expect((await upload(uid, { workspaceId: "ws", kind, name: "a" }, "data", type)).status).toBe(status);
    expect(h.bucket.size).toBe(3);
  });

  it("enforces the size limit on the actual bytes", async () => {
    const res = await upload("owner", { workspaceId: "ws", kind: "logos", name: "a.png" }, new Uint8Array(5 * 1024 * 1024 + 1), "image/png");
    expect(res.status).toBe(413);
  });
});

describe("opening private files", () => {
  it.each([
    ["owner", 200],
    ["viewer", 200],
    ["cofounderA", 200],
    ["cofounderB", 403],
    ["outsider", 403],
    [undefined, 401],
  ])("%s -> %i", async (uid, status) => {
    expect((await link(json(uid, "POST", docRef))).status).toBe(status);
  });

  it("hides records without a company from co-founders", async () => {
    const key = DOC.replace("1111.pdf", "9999.pdf");
    expect((await link(json("cofounderA", "POST", { ...docRef, recordId: "d2", key }))).status).toBe(403);
  });

  it("refuses a file that isn't on the given record, or of the wrong kind", async () => {
    expect((await link(json("owner", "POST", { ...docRef, recordId: "d2" }))).status).toBe(403);
    expect((await link(json("owner", "POST", { ...docRef, key: RECEIPT }))).status).toBe(400);
    expect((await link(json("owner", "POST", { ...docRef, recordId: "../members/owner" }))).status).toBe(400);
  });

  it("serves PDFs inline and scriptable types as downloads", async () => {
    const open = async (ref: unknown) => {
      const { url } = await (await link(json("owner", "POST", ref))).json();
      return download(new Request(ORIGIN + url));
    };
    const pdf = await open(docRef);
    expect(await pdf.text()).toBe("hello");
    expect(pdf.headers.get("content-disposition")).toMatch(/^inline; filename="Contract\.pdf"/);
    expect(pdf.headers.get("cache-control")).toBe("private, no-store");
    expect((await open(receiptRef)).headers.get("content-disposition")).toMatch(/^attachment;/);
  });

  it("refuses an unsigned download", async () => {
    expect((await download(new Request(`${ORIGIN}/api/files/download?key=${DOC}&name=x`))).status).toBe(403);
  });
});

describe("public files", () => {
  const get = (key: string) =>
    publicFile(new Request(ORIGIN), { params: Promise.resolve({ key: key.split("/") }) });

  it("serves logos sandboxed and never private kinds", async () => {
    const logo = await get(LOGO);
    expect(logo.status).toBe(200);
    expect(logo.headers.get("content-security-policy")).toContain("sandbox");
    expect((await get(DOC)).status).toBe(404);
    expect((await get(RECEIPT)).status).toBe(404);
  });
});

describe("delete", () => {
  it.each([
    ["owner", receiptRef, 200],
    ["accountant", receiptRef, 200],
    ["cofounderA", receiptRef, 200],
    ["employee", receiptRef, 403],
    ["cofounderB", receiptRef, 403],
    ["employee", docRef, 200],
    ["viewer", docRef, 403],
    ["outsider", docRef, 403],
  ])("%s deleting %o -> %i", async (uid, ref, status) => {
    expect((await DELETE(json(uid, "DELETE", ref))).status).toBe(status);
    expect(h.bucket.has(ref.key)).toBe(status !== 200);
  });
});
