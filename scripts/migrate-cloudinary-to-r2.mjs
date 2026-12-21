/**
 * One-time move of every stored file from Cloudinary to the R2 bucket.
 *
 * Safe to re-run: object keys are derived from the source URL, and records
 * that already have a `key` are skipped. Nothing is deleted from Cloudinary,
 * and the old url/publicId/resourceType fields stay on the records, so app
 * versions from before and after the move both keep working.
 *
 *   node --env-file=.dev.vars scripts/migrate-cloudinary-to-r2.mjs            dry run
 *   ... --apply                          documents, receipts, investment files
 *   ... --apply --logos --backup <file>  company logos. This replaces logoUrl,
 *                                        so run it only once the R2 version of
 *                                        the app is live; old URLs go to <file>.
 *
 * Uses the wrangler login for R2 and the Firebase service account for Firestore.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { cert, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

const run = promisify(execFile);
const BUCKET = "founderos-files";
const WRANGLER = path.resolve("node_modules/wrangler/bin/wrangler.js");
const CONCURRENCY = 6;

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const logos = args.includes("--logos");
const backupFile = args.includes("--backup") ? args[args.indexOf("--backup") + 1] : undefined;
if (apply && logos && !backupFile) throw new Error("--logos needs --backup <file> for the old URLs");

initializeApp({
  credential: cert({
    projectId: process.env.FIREBASE_ADMIN_PROJECT_ID,
    clientEmail: process.env.FIREBASE_ADMIN_CLIENT_EMAIL,
    privateKey: process.env.FIREBASE_ADMIN_PRIVATE_KEY?.replace(/\\n/g, "\n"),
  }),
});
const db = getFirestore();

const TYPES = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  svg: "image/svg+xml",
  txt: "text/plain",
  csv: "text/csv",
  zip: "application/zip",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};
const extOf = (s) => (s ?? "").match(/\.([A-Za-z0-9]{1,10})$/)?.[1]?.toLowerCase();
const isCloudinary = (url) => typeof url === "string" && new URL(url, "http://x").host === "res.cloudinary.com";
const sha = (data) => createHash("sha256").update(data).digest("hex");

/** Same shape as buildFileKey in src/lib/files/keys.ts, but repeatable. */
function keyFor(workspaceId, kind, url, ext) {
  const h = sha(url);
  const uuid = [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20, 32)].join("-");
  return `workspaces/${workspaceId}/${kind}/${uuid}${ext ? `.${ext}` : ""}`;
}

/** @returns {Promise<Array<{workspaceId, kind, url, name?, contentType?, size?, save}>>} */
async function findFiles() {
  const files = [];
  const workspaces = await db.collection("workspaces").get();
  await Promise.all(
    workspaces.docs.map(async (ws) => {
      const pending = (f) => !f.key && isCloudinary(f.url);
      if (logos) {
        for (const c of (await ws.ref.collection("companies").get()).docs) {
          const url = c.data().logoUrl;
          if (!isCloudinary(url)) continue;
          files.push({
            workspaceId: ws.id, kind: "logos", url,
            save: (key) => saveIf(c.ref, (d) => d.logoUrl === url && { logoUrl: `/api/files/public/${key}` }),
          });
        }
        return;
      }
      for (const d of (await ws.ref.collection("documents").get()).docs) {
        const f = d.data();
        if (!pending(f)) continue;
        files.push({ ...f, workspaceId: ws.id, kind: "documents", save: (key) => saveIf(d.ref, (r) => r.url === f.url && { key }) });
      }
      for (const [collection, field, kind] of [
        ["expenses", "receipts", "receipts"],
        ["investments", "documents", "investment-documents"],
      ]) {
        for (const d of (await ws.ref.collection(collection).get()).docs) {
          for (const f of (d.data()[field] ?? []).filter(pending)) {
            files.push({
              ...f, workspaceId: ws.id, kind,
              save: (key) => saveIf(d.ref, (r) => ({ [field]: (r[field] ?? []).map((a) => (a.url === f.url ? { ...a, key } : a)) })),
            });
          }
        }
      }
    })
  );
  return files;
}

/** Re-reads inside a transaction so an edit made meanwhile isn't overwritten. */
function saveIf(ref, patch) {
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const update = snap.exists && patch(snap.data());
    if (update) tx.update(ref, update);
  });
}

async function migrate(file, dir, index) {
  const res = await fetch(file.url, { signal: AbortSignal.timeout(60_000) });
  if (res.status === 404) return "missing";
  if (!res.ok) throw new Error(`download returned ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  if (file.size && file.size !== bytes.length) console.warn(`  size differs: ${file.kind} recorded ${file.size}, got ${bytes.length}`);

  const recorded = file.contentType ?? (file.kind === "logos" ? res.headers.get("content-type") : undefined);
  const nameExt = extOf(file.name) ?? extOf(new URL(file.url).pathname);
  const ext = recorded === "application/pdf" ? "pdf" : nameExt;
  const contentType = recorded ?? TYPES[ext] ?? "application/octet-stream";
  if (!apply) return "would copy";

  const key = keyFor(file.workspaceId, file.kind, file.url, ext);
  const [up, down] = [path.join(dir, `${index}.up`), path.join(dir, `${index}.down`)];
  await writeFile(up, bytes);
  const r2 = (...a) => run(process.execPath, [WRANGLER, "r2", "object", ...a, "--remote"]);
  await r2("put", `${BUCKET}/${key}`, "--file", up, "--content-type", contentType);
  await r2("get", `${BUCKET}/${key}`, "--file", down);
  if (sha(await readFile(down)) !== sha(bytes)) throw new Error("the stored copy doesn't match the original");
  await file.save(key);
  return "copied";
}

const files = await findFiles();
console.log(`${files.length} file(s) still on Cloudinary${apply ? "" : " (dry run)"}`);
if (apply && logos) {
  await writeFile(backupFile, JSON.stringify(files.map(({ workspaceId, url }) => ({ workspaceId, url })), null, 2));
}

const dir = await mkdtemp(path.join(tmpdir(), "r2-migration-"));
const tally = {};
let next = 0;
try {
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      while (next < files.length) {
        const i = next++;
        const outcome = await migrate(files[i], dir, i).catch((err) => {
          console.error(`  failed: ${files[i].kind} in ${files[i].workspaceId}: ${err.message.split("\n")[0]}`);
          return "failed";
        });
        const label = `${files[i].kind}: ${outcome}`;
        tally[label] = (tally[label] ?? 0) + 1;
      }
    })
  );
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.table(tally);
if (Object.keys(tally).some((k) => k.endsWith("failed"))) process.exitCode = 1;
