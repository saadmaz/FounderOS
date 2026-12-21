"use client";

import { addDoc, collection, deleteDoc, deleteField, doc, orderBy, updateDoc, where } from "firebase/firestore";
import { trackEvent } from "@/lib/analytics";
import { deleteFile, uploadFile } from "@/lib/files/client";
import { db } from "@/lib/firebase/client";
import type { DocumentFile } from "@/lib/types";
import { now } from "./firestore-helpers";
import { companyConstraints, scopeKey, useCompanyScope } from "./company-scope";
import { useCollection } from "./use-collection";

const path = (workspaceId: string) => `workspaces/${workspaceId}/documents`;

/** Newest-to-oldest by the user-editable `date` field, falling back to
 * `createdAt` for documents uploaded before `date` existed. Sorted
 * client-side (rather than an `orderBy("date")` query) so those older,
 * dateless documents don't silently disappear from the list - Firestore's
 * `orderBy` excludes any doc missing the ordered field entirely. */
function sortByDate(docs: DocumentFile[]): DocumentFile[] {
  return [...docs].sort((a, b) => (b.date ?? b.createdAt) - (a.date ?? a.createdAt));
}

export function useDocuments(workspaceId: string | null, companyId?: string) {
  const scope = useCompanyScope();
  const filter = companyConstraints(scope, companyId);
  const constraints = [...(filter ?? []), orderBy("createdAt", "desc")];
  const result = useCollection<DocumentFile>(workspaceId && filter ? path(workspaceId) : null, constraints, [
    workspaceId,
    companyId,
    scopeKey(scope),
  ]);
  return { ...result, data: sortByDate(result.data) };
}

/** Direct contactId query rather than piggybacking on useDocuments(companyId)
 * + a client-side filter - a document stays attached to its contact even if
 * that contact's company field is later changed. */
export function useDocumentsByContact(workspaceId: string | null, contactId: string | null) {
  const scope = useCompanyScope();
  const filter = companyConstraints(scope);
  const result = useCollection<DocumentFile>(
    workspaceId && contactId && filter ? path(workspaceId) : null,
    [where("contactId", "==", contactId), ...(filter ?? []), orderBy("createdAt", "desc")],
    [workspaceId, contactId, scopeKey(scope)]
  );
  return { ...result, data: sortByDate(result.data) };
}

/** Direct dealId query, same rationale as useDocumentsByContact above - a
 * document sent for a specific deal (a proposal, a signed quote) stays
 * attached to that deal regardless of which company/contact it's also
 * tagged with. */
export function useDocumentsByDeal(workspaceId: string | null, dealId: string | null) {
  const scope = useCompanyScope();
  const filter = companyConstraints(scope);
  const result = useCollection<DocumentFile>(
    workspaceId && dealId && filter ? path(workspaceId) : null,
    [where("dealId", "==", dealId), ...(filter ?? []), orderBy("createdAt", "desc")],
    [workspaceId, dealId, scopeKey(scope)]
  );
  return { ...result, data: sortByDate(result.data) };
}

/**
 * Uploads the file to storage, then writes the metadata doc that the
 * rest of the app (list, filters, etc.) actually queries against.
 */
export async function uploadDocument(
  workspaceId: string,
  input: {
    file: File;
    name?: string;
    companyId?: string;
    contactId?: string;
    dealId?: string;
    description?: string;
    uploadedBy: string;
    date?: number;
  }
) {
  const key = await uploadFile(workspaceId, "documents", input.file);

  const ts = now();
  const ref = await addDoc(collection(db, path(workspaceId)), {
    workspaceId,
    ...(input.companyId ? { companyId: input.companyId } : {}),
    ...(input.contactId ? { contactId: input.contactId } : {}),
    ...(input.dealId ? { dealId: input.dealId } : {}),
    name: input.name?.trim() || input.file.name,
    ...(input.description ? { description: input.description } : {}),
    key,
    contentType: input.file.type || "application/octet-stream",
    size: input.file.size,
    uploadedBy: input.uploadedBy,
    date: input.date ?? ts,
    createdAt: ts,
  });
  trackEvent("document_uploaded", { content_type: input.file.type, size: input.file.size });
  return ref;
}

/**
 * Edits a document's metadata (title, description, company) - the
 * stored file itself is untouched. `companyId` uses deleteField()
 * rather than being omitted or written as `null`: updateDoc only ever
 * touches the keys it's given, so clearing "no company" has to actually
 * remove the field to match how uploadDocument never writes it in the
 * first place.
 */
export async function updateDocument(
  workspaceId: string,
  documentId: string,
  patch: { name: string; description: string; companyId?: string; date: number }
) {
  const result = await updateDoc(doc(db, path(workspaceId), documentId), {
    name: patch.name,
    description: patch.description,
    companyId: patch.companyId ? patch.companyId : deleteField(),
    date: patch.date,
  });
  trackEvent("document_updated");
  return result;
}

/** Removes both the stored file and the Firestore metadata doc. Throws if
 * the file delete fails, rather than silently deleting only the metadata. */
export async function deleteDocument(workspaceId: string, document: DocumentFile) {
  if (document.key) await deleteFile({ collection: "documents", recordId: document.id, key: document.key });
  const result = await deleteDoc(doc(db, path(workspaceId), document.id));
  trackEvent("document_deleted");
  return result;
}
