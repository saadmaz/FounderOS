"use client";

import { useEffect, useState } from "react";
import {
  doc,
  getDoc,
  onSnapshot,
  type QueryDocumentSnapshot,
  orderBy,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { trackEvent } from "@/lib/analytics";
import { db } from "@/lib/firebase/client";
import type { Company } from "@/lib/types";
import { scopeKey, useCompanyScope } from "./company-scope";
import { fromFirestore, now } from "./firestore-helpers";
import { useCollection } from "./use-collection";

const path = (workspaceId: string) => `workspaces/${workspaceId}/companies`;

export function useCompanies(workspaceId: string | null) {
  const scope = useCompanyScope();
  const all = useCollection<Company>(
    workspaceId && !scope ? path(workspaceId) : null,
    [orderBy("name", "asc")],
    [workspaceId]
  );
  const scoped = useScopedCompanies(workspaceId, scope);
  return scope ? scoped : all;
}

/** Co-founders can only read their own companies, so instead of a
 * collection query (which their rules would reject) this subscribes to
 * each company doc directly. */
function useScopedCompanies(workspaceId: string | null, scope: string[] | null) {
  const [data, setData] = useState<Company[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const key = scopeKey(scope);

  useEffect(() => {
    if (!workspaceId || !scope) return;
    const byId = new Map<string, Company>();
    let pending = scope.length;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(pending > 0);
    if (pending === 0) setData([]);
    const publish = () =>
      setData([...byId.values()].sort((a, b) => a.name.localeCompare(b.name)));
    const unsubs = scope.map((id) => {
      let first = true;
      const done = () => {
        if (first && --pending === 0) setLoading(false);
        first = false;
      };
      return onSnapshot(
        doc(db, path(workspaceId), id),
        (snap) => {
          if (snap.exists()) byId.set(id, fromFirestore<Company>(snap as QueryDocumentSnapshot));
          else byId.delete(id);
          publish();
          done();
        },
        (err) => {
          setError(err as Error);
          done();
        }
      );
    });
    return () => unsubs.forEach((u) => u());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceId, key]);

  return { data, loading, error };
}

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "") || "company";
}

/** Finds a company doc ID derived from the name (e.g. "Spectrify AI" ->
 * "spectrifyai"), appending 2, 3, ... when another company in the workspace
 * already has that slug - keeps company URLs short and readable instead of
 * raw Firestore IDs. */
async function uniqueCompanySlug(workspaceId: string, name: string): Promise<string> {
  const base = slugify(name);
  let candidate = base;
  let n = 2;
  while ((await getDoc(doc(db, path(workspaceId), candidate))).exists()) {
    candidate = `${base}${n}`;
    n++;
  }
  return candidate;
}

export async function createCompany(
  workspaceId: string,
  input: Pick<Company, "name" | "type" | "status" | "stage" | "currency" | "color"> &
    Partial<Company>
) {
  const ts = now();
  const id = await uniqueCompanySlug(workspaceId, input.name);
  const ref = doc(db, path(workspaceId), id);
  await setDoc(ref, {
    ...input,
    workspaceId,
    createdAt: ts,
    updatedAt: ts,
    archivedAt: null,
  });
  trackEvent("company_created", { company_type: input.type, stage: input.stage });
  return ref;
}

export async function updateCompany(
  workspaceId: string,
  companyId: string,
  patch: Partial<Company>
) {
  return updateDoc(doc(db, path(workspaceId), companyId), {
    ...patch,
    updatedAt: now(),
  });
}

export async function archiveCompany(workspaceId: string, companyId: string) {
  const result = await updateCompany(workspaceId, companyId, {
    status: "archived",
    archivedAt: now(),
  });
  trackEvent("company_archived");
  return result;
}

export async function restoreCompany(workspaceId: string, companyId: string) {
  return updateCompany(workspaceId, companyId, {
    status: "active",
    archivedAt: null,
  });
}
