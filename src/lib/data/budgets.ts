"use client";

import { addDoc, collection, doc, orderBy, updateDoc, deleteDoc } from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import { dueBudgets } from "@/lib/finance/schedule";
import type { Budget } from "@/lib/types";
import { createIfAbsent, now, omitUndefined } from "./firestore-helpers";
import { companyConstraints, scopeKey, useCompanyScope } from "./company-scope";
import { useCollection } from "./use-collection";

const path = (workspaceId: string) => `workspaces/${workspaceId}/budgets`;

export function useBudgets(workspaceId: string | null, companyId?: string) {
  const scope = useCompanyScope();
  const filter = companyConstraints(scope, companyId);
  const constraints = [...(filter ?? []), orderBy("periodStart", "desc")];
  return useCollection<Budget>(workspaceId && filter ? path(workspaceId) : null, constraints, [
    workspaceId,
    companyId,
    scopeKey(scope),
  ]);
}

export async function createBudget(
  workspaceId: string,
  input: Pick<Budget, "companyId" | "category" | "period" | "periodStart" | "allocatedAmount" | "currency"> &
    Partial<Budget>
) {
  const ts = now();
  return addDoc(collection(db, path(workspaceId)), {
    ...input,
    workspaceId,
    createdAt: ts,
    updatedAt: ts,
  });
}

export async function updateBudget(workspaceId: string, budgetId: string, patch: Partial<Budget>) {
  return updateDoc(
    doc(db, path(workspaceId), budgetId),
    omitUndefined({
      ...patch,
      updatedAt: now(),
    })
  );
}

export async function deleteBudget(workspaceId: string, budgetId: string) {
  return deleteDoc(doc(db, path(workspaceId), budgetId));
}

/** Creates the periods every repeating budget is due (see dueBudgets). Safe
 * to call each time Finance loads, from any number of tabs or people. */
export async function rolloverRecurringBudgets(workspaceId: string, budgets: Budget[]) {
  for (const { id, data } of dueBudgets(budgets, now())) {
    await createIfAbsent(path(workspaceId), id, { ...data, workspaceId });
  }
}
