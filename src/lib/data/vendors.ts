"use client";

import { addDoc, collection, doc, orderBy, updateDoc, deleteDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import type { Vendor } from "@/lib/types";
import { now, omitUndefined } from "./firestore-helpers";
import { companyConstraints, scopeKey, useCompanyScope } from "./company-scope";
import { useCollection } from "./use-collection";

const path = (workspaceId: string) => `workspaces/${workspaceId}/vendors`;

export function useVendors(workspaceId: string | null) {
  const scope = useCompanyScope();
  const filter = companyConstraints(scope);
  return useCollection<Vendor>(
    workspaceId && filter ? path(workspaceId) : null,
    [...(filter ?? []), orderBy("name", "asc")],
    [workspaceId, scopeKey(scope)]
  );
}

export async function createVendor(
  workspaceId: string,
  input: Pick<Vendor, "companyId" | "name"> & Partial<Vendor>
) {
  const ts = now();
  return addDoc(collection(db, path(workspaceId)), {
    ...input,
    workspaceId,
    createdAt: ts,
    updatedAt: ts,
  });
}

export async function updateVendor(workspaceId: string, vendorId: string, patch: Partial<Vendor>) {
  return updateDoc(
    doc(db, path(workspaceId), vendorId),
    omitUndefined({
      ...patch,
      updatedAt: now(),
    })
  );
}

export async function deleteVendor(workspaceId: string, vendorId: string) {
  return deleteDoc(doc(db, path(workspaceId), vendorId));
}
