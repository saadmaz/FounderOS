/**
 * Who may touch which file. Mirrors firestore.rules: a file is exactly as
 * readable/deletable as the record it's attached to, including the company
 * scoping of co-founders. Keep the two in sync.
 */
import "server-only";
import { CONTRIBUTOR_ROLES, FINANCE_ROLES, getMember, MANAGER_ROLES } from "@/lib/auth/server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import type { Role } from "@/lib/types";
import { type FileKind, type FileRecordCollection, type FileRef, parseFileKey, RECORD_KINDS } from "./keys";

/** Co-founders upload for their own companies. At upload time there's no
 * record yet, so only the role is checked: an unattached file is unreadable
 * until it's referenced by a record the caller was allowed to write. */
const UPLOAD_ROLES: Record<FileKind, readonly Role[]> = {
  documents: [...CONTRIBUTOR_ROLES, "cofounder"],
  receipts: [...FINANCE_ROLES, "cofounder"],
  "investment-documents": [...FINANCE_ROLES, "cofounder"],
  logos: [...MANAGER_ROLES, "cofounder"],
  avatars: [...CONTRIBUTOR_ROLES, "viewer", "cofounder"],
};

const DELETE_ROLES: Record<FileRecordCollection, readonly Role[]> = {
  documents: CONTRIBUTOR_ROLES,
  expenses: FINANCE_ROLES,
  investments: FINANCE_ROLES,
};

export async function canUpload(uid: string, workspaceId: string, kind: FileKind): Promise<boolean> {
  const member = await getMember(workspaceId, uid);
  return member !== null && UPLOAD_ROLES[kind].includes(member.role);
}

/** Validates an untrusted request body into a FileRef. */
export function parseFileRef(body: unknown): FileRef | null {
  const { collection, recordId, key } = (body ?? {}) as Record<string, unknown>;
  if (typeof collection !== "string" || !Object.hasOwn(RECORD_KINDS, collection)) return null;
  if (typeof recordId !== "string" || !/^[A-Za-z0-9_-]+$/.test(recordId)) return null;
  if (typeof key !== "string") return null;
  const ref = { collection: collection as FileRecordCollection, recordId, key };
  return parseFileKey(key)?.kind === RECORD_KINDS[ref.collection] ? ref : null;
}

type AttachedFile = { key?: string; name?: string };

/** The file's display name if the caller may perform `action`, else null.
 * One answer for "no such record", "file isn't on it" and "not allowed", so
 * the response doesn't reveal which. */
export async function authorizeFile(
  uid: string,
  ref: FileRef,
  action: "read" | "delete"
): Promise<{ name: string } | null> {
  const parsed = parseFileKey(ref.key);
  if (!parsed) return null;
  const { workspaceId } = parsed;

  const [member, snap] = await Promise.all([
    getMember(workspaceId, uid),
    getAdminFirestore().doc(`workspaces/${workspaceId}/${ref.collection}/${ref.recordId}`).get(),
  ]);
  const record = snap.data();
  if (!member || !record) return null;

  const allowed =
    member.role === "cofounder"
      ? typeof record.companyId === "string" && member.companyIds.includes(record.companyId)
      : action === "read" || DELETE_ROLES[ref.collection].includes(member.role);
  if (!allowed) return null;

  const files: AttachedFile[] =
    ref.collection === "documents"
      ? [{ key: record.key, name: record.name }]
      : ((ref.collection === "expenses" ? record.receipts : record.documents) ?? []);
  const file = files.find((f) => f.key === ref.key);
  return file ? { name: file.name || "file" } : null;
}
