"use client";

import { deleteFile, uploadFile } from "@/lib/files/client";
import { RECORD_KINDS } from "@/lib/files/keys";
import type { FinanceAttachment } from "@/lib/types";

type FinanceCollection = "expenses" | "investments";

/** Stable identity for list keys and comparisons, including for the few
 * attachments whose file no longer exists. */
export const attachmentId = (a: FinanceAttachment) => a.key ?? `missing:${a.name}:${a.size}`;

export const withoutAttachments = (all: FinanceAttachment[] | undefined, removed: FinanceAttachment[]) =>
  (all ?? []).filter((a) => !removed.some((r) => attachmentId(r) === attachmentId(a)));

/** Best-effort: a storage hiccup must never block someone from editing or
 * deleting the record itself. Call it before the record drops its
 * reference to the files - that's what authorizes the delete. */
export async function deleteAttachments(
  collection: FinanceCollection,
  recordId: string,
  attachments: FinanceAttachment[] | undefined
) {
  await Promise.all(
    (attachments ?? []).map((a) => a.key && deleteFile({ collection, recordId, key: a.key }).catch(() => {}))
  );
}

/** Applies a form's attachment edits: uploads newly staged files, deletes
 * the ones the user removed, and returns the full list to save. */
export async function resolveAttachments(
  workspaceId: string,
  collection: FinanceCollection,
  record: { id: string; attachments?: FinanceAttachment[] } | null,
  edits: { added: File[]; removed: FinanceAttachment[] }
): Promise<FinanceAttachment[]> {
  const uploaded = await Promise.all(
    edits.added.map(async (file) => ({
      key: await uploadFile(workspaceId, RECORD_KINDS[collection], file),
      name: file.name,
      size: file.size,
    }))
  );
  if (record) await deleteAttachments(collection, record.id, edits.removed);
  return [...withoutAttachments(record?.attachments, edits.removed), ...uploaded];
}
