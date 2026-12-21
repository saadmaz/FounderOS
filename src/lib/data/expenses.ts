"use client";

import {
  addDoc,
  collection,
  deleteField,
  doc,
  orderBy,
  updateDoc,
  deleteDoc,
  writeBatch,
} from "firebase/firestore";
import { deleteAttachments } from "./attachments";
import { db } from "@/lib/firebase/client";
import { dueExpenses } from "@/lib/finance/schedule";
import type { Expense, ExpenseFunding, ExpenseStatus } from "@/lib/types";
import { createIfAbsent, now, omitUndefined } from "./firestore-helpers";
import { companyConstraints, scopeKey, useCompanyScope } from "./company-scope";
import { useCollection } from "./use-collection";

const path = (workspaceId: string) => `workspaces/${workspaceId}/expenses`;

export function useExpenses(workspaceId: string | null, companyId?: string) {
  const scope = useCompanyScope();
  const filter = companyConstraints(scope, companyId);
  const constraints = [...(filter ?? []), orderBy("date", "desc")];
  return useCollection<Expense>(workspaceId && filter ? path(workspaceId) : null, constraints, [
    workspaceId,
    companyId,
    scopeKey(scope),
  ]);
}

export async function createExpense(
  workspaceId: string,
  input: Pick<
    Expense,
    "companyId" | "title" | "category" | "amount" | "currency" | "date" | "status" | "createdBy"
  > &
    Partial<Expense>
) {
  const ts = now();
  return addDoc(collection(db, path(workspaceId)), {
    ...input,
    workspaceId,
    createdAt: ts,
    updatedAt: ts,
  });
}

export async function updateExpense(workspaceId: string, expenseId: string, patch: Partial<Expense>) {
  // omitUndefined so `field: undefined` (clearing an optional value) never
  // hits updateDoc, which throws on any undefined field value.
  return updateDoc(
    doc(db, path(workspaceId), expenseId),
    omitUndefined({
      ...patch,
      updatedAt: now(),
    })
  );
}

/** Flips an expense's status and keeps the reimbursement audit trail
 * (reimbursedAt/reimbursedBy) in sync: stamped with `reimbursedAt` (defaults
 * to `now()`, but callers can pass a user-picked date so a reimbursement
 * that actually happened earlier isn't misrecorded as today) / `memberId`
 * when moving to "reimbursed", cleared with deleteField() otherwise -
 * bypasses updateExpense/omitUndefined (which only ever *omits* undefined
 * keys, never clears a stored one) since reverting to "pending" needs the
 * old reimbursement date actually gone, not just unmentioned in this write. */
export async function setExpenseStatus(
  workspaceId: string,
  expenseId: string,
  status: ExpenseStatus,
  memberId?: string,
  reimbursedAt?: number
) {
  const reimbursing = status === "reimbursed";
  return updateDoc(doc(db, path(workspaceId), expenseId), {
    status,
    updatedAt: now(),
    reimbursedAt: reimbursing ? (reimbursedAt ?? now()) : deleteField(),
    reimbursedBy: reimbursing && memberId ? memberId : deleteField(),
  });
}

/** Sets or clears an expense's recurringInterval - bypasses updateExpense/
 * omitUndefined (same reasoning as setExpenseStatus above) so unchecking
 * "repeat" on an expense actually stops rolloverRecurringExpenses from
 * continuing its chain, instead of silently leaving the old interval
 * sitting in Firestore. */
export async function setExpenseRecurring(
  workspaceId: string,
  expenseId: string,
  interval: Expense["recurringInterval"]
) {
  return updateDoc(doc(db, path(workspaceId), expenseId), {
    updatedAt: now(),
    recurringInterval: interval ?? deleteField(),
  });
}

/** Sets where an expense was paid from and, for personal ones, who paid -
 * clearing payer fields that no longer apply (deleteField, same reasoning as
 * setExpenseStatus). Moving to company funds also drops any reimbursement,
 * since nothing is owed back on those. */
export async function setExpenseFunding(
  workspaceId: string,
  expenseId: string,
  funding: { fundedBy: ExpenseFunding; paidById?: string; paidByName?: string }
) {
  const personal = funding.fundedBy === "personal";
  return updateDoc(doc(db, path(workspaceId), expenseId), {
    fundedBy: funding.fundedBy,
    paidById: personal && funding.paidById ? funding.paidById : deleteField(),
    paidByName: personal && !funding.paidById && funding.paidByName ? funding.paidByName : deleteField(),
    ...(personal ? {} : { status: "pending" satisfies ExpenseStatus, reimbursedAt: deleteField(), reimbursedBy: deleteField() }),
    updatedAt: now(),
  });
}

/** Sets or clears the project an expense is tagged to (deleteField to
 * clear, same reasoning as setExpenseStatus). */
export async function setExpenseProject(workspaceId: string, expenseId: string, projectId: string | undefined) {
  return updateDoc(doc(db, path(workspaceId), expenseId), {
    projectId: projectId ?? deleteField(),
    updatedAt: now(),
  });
}

/** Same as setExpenseStatus("reimbursed") but for many expenses in one
 * Firestore batch (a single payout covering several logged expenses),
 * chunked at 400 writes/batch (Firestore's limit is 500). */
export async function bulkMarkExpensesReimbursed(
  workspaceId: string,
  expenseIds: string[],
  memberId?: string,
  reimbursedAt?: number
) {
  const ts = reimbursedAt ?? now();
  const updatedAt = now();
  for (let i = 0; i < expenseIds.length; i += 400) {
    const batch = writeBatch(db);
    for (const id of expenseIds.slice(i, i + 400)) {
      batch.update(doc(db, path(workspaceId), id), {
        status: "reimbursed" satisfies ExpenseStatus,
        updatedAt,
        reimbursedAt: ts,
        ...(memberId ? { reimbursedBy: memberId } : {}),
      });
    }
    await batch.commit();
  }
}

/** Creates the occurrences every recurring expense is due (see dueExpenses).
 * Safe to call each time Finance loads, from any number of tabs or people. */
export async function rolloverRecurringExpenses(workspaceId: string, expenses: Expense[]) {
  for (const { id, data } of dueExpenses(expenses, now())) {
    await createIfAbsent(path(workspaceId), id, omitUndefined({ ...data, workspaceId }));
  }
}

/** Deletes the expense and, best-effort, every attached receipt - a
 * storage hiccup shouldn't block someone from deleting the underlying
 * expense record. */
export async function deleteExpense(workspaceId: string, expenseId: string, receipts?: Expense["receipts"]) {
  await deleteAttachments("expenses", expenseId, receipts);
  return deleteDoc(doc(db, path(workspaceId), expenseId));
}
