/**
 * firestore.rules is the app's real authorization layer - the browser talks
 * to Firestore directly - so it's tested against the emulator, over plain
 * REST. Run with `npm run test:rules`.
 */
import { beforeEach, describe, expect, it } from "vitest";

const PROJECT = "demo-founderos";
const HOST = `http://${process.env.FIRESTORE_EMULATOR_HOST}`;
const DOCS = `projects/${PROJECT}/databases/(default)/documents`;

type Data = Record<string, unknown>;
const encode = (v: unknown): Data =>
  Array.isArray(v)
    ? { arrayValue: { values: v.map(encode) } }
    : typeof v === "number"
      ? { integerValue: String(v) }
      : { stringValue: v };
const fields = (data: Data) => Object.fromEntries(Object.entries(data).map(([k, v]) => [k, encode(v)]));

/** The emulator accepts unsigned tokens, and "owner" as a rules bypass. */
function token(uid: string) {
  const part = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const claims = { sub: uid, user_id: uid, aud: PROJECT, iss: `https://securetoken.google.com/${PROJECT}`, iat: 0, exp: 4102444800 };
  return `${part({ alg: "none", typ: "JWT" })}.${part(claims)}.`;
}

async function commit(as: string | null, write: Data) {
  const res = await fetch(`${HOST}/v1/${DOCS}:commit`, {
    method: "POST",
    headers: { authorization: `Bearer ${as === null ? "owner" : token(as)}` },
    body: JSON.stringify({ writes: [write] }),
  });
  return res.status;
}
const name = (path: string) => `${DOCS}/${path}`;
const create = (as: string | null, path: string, data: Data) =>
  commit(as, { update: { name: name(path), fields: fields(data) }, currentDocument: { exists: false } });
const update = (as: string | null, path: string, data: Data) =>
  commit(as, {
    update: { name: name(path), fields: fields(data) },
    updateMask: { fieldPaths: Object.keys(data) },
    currentDocument: { exists: true },
  });
const remove = (as: string, path: string) => commit(as, { delete: name(path) });
const read = async (as: string, path: string) =>
  (await fetch(`${HOST}/v1/${DOCS}/${path}`, { headers: { authorization: `Bearer ${token(as)}` } })).status;

const [OK, DENIED] = [200, 403];

beforeEach(async () => {
  await fetch(`${HOST}/emulator/v1/${DOCS}`, { method: "DELETE" });
  const seed: Record<string, Data> = {
    "workspaces/w": { name: "W", createdBy: "owner" },
    "workspaces/w/members/owner": { role: "owner" },
    "workspaces/w/members/admin": { role: "admin" },
    "workspaces/w/members/employee": { role: "employee" },
    "workspaces/w/members/viewer": { role: "viewer" },
    "workspaces/w/members/cofounder": { role: "cofounder", companyIds: ["a"] },
    "workspaces/w/companies/a": { name: "A" },
    "workspaces/w/companies/b": { name: "B" },
    "workspaces/w/documents/inA": { companyId: "a" },
    "workspaces/w/documents/inB": { companyId: "b" },
    "workspaces/w/expenses/inA": { companyId: "a", amount: 1 },
  };
  const results = await Promise.all(Object.entries(seed).map(([path, data]) => create(null, path, data)));
  expect(new Set(results)).toEqual(new Set([OK]));
});

describe("tenant isolation", () => {
  it("hides a workspace from non-members", async () => {
    expect(await read("stranger", "workspaces/w")).toBe(DENIED);
    expect(await read("stranger", "workspaces/w/documents/inA")).toBe(DENIED);
    expect(await create("stranger", "workspaces/w/documents/x", { companyId: "a" })).toBe(DENIED);
  });

  it("limits co-founders to their own companies", async () => {
    expect(await read("cofounder", "workspaces/w/documents/inA")).toBe(OK);
    expect(await read("cofounder", "workspaces/w/documents/inB")).toBe(DENIED);
    expect(await update("cofounder", "workspaces/w/documents/inA", { companyId: "b" })).toBe(DENIED);
    expect(await update("cofounder", "workspaces/w/members/cofounder", { companyIds: ["a", "b"] })).toBe(DENIED);
  });
});

describe("roles", () => {
  it("gates writes", async () => {
    expect(await create("viewer", "workspaces/w/documents/x", { companyId: "a" })).toBe(DENIED);
    expect(await create("employee", "workspaces/w/documents/x", { companyId: "a" })).toBe(OK);
    expect(await update("employee", "workspaces/w/expenses/inA", { amount: 2 })).toBe(DENIED);
    expect(await update("admin", "workspaces/w/expenses/inA", { amount: 2 })).toBe(OK);
  });

  it("never lets anyone grant themselves or others ownership", async () => {
    expect(await update("employee", "workspaces/w/members/employee", { role: "admin" })).toBe(DENIED);
    expect(await update("admin", "workspaces/w/members/admin", { role: "owner" })).toBe(DENIED);
    expect(await update("admin", "workspaces/w/members/owner", { role: "viewer" })).toBe(DENIED);
    expect(await remove("admin", "workspaces/w/members/owner")).toBe(DENIED);
  });

  it("lets an admin rename the workspace but not take it over", async () => {
    expect(await update("admin", "workspaces/w", { name: "New" })).toBe(OK);
    // createdBy is what the owner bootstrap rule trusts: changing it, then
    // re-creating your own membership, would make you an owner.
    expect(await update("admin", "workspaces/w", { createdBy: "admin" })).toBe(DENIED);
    expect(await remove("admin", "workspaces/w/members/admin")).toBe(OK);
    expect(await create("admin", "workspaces/w/members/admin", { role: "owner" })).toBe(DENIED);
  });
});
