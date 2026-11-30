import type { Expense, ExpenseFunding, Investment, WorkspaceMember } from "@/lib/types";

/**
 * The money model behind Finance, kept pure so every screen agrees:
 *
 * - Investments are capital a person put into the company. Together they
 *   form the company's funds.
 * - An expense is paid either from those company funds, or personally by
 *   someone, in which case the company owes it back.
 * - Reimbursing a personal expense is paid out of company funds.
 *
 * So: available funds = invested - spent from funds - reimbursed, and what
 * the company owes a person = their personal expenses not yet reimbursed.
 * Amounts stay per currency throughout (there's no FX conversion).
 */

export type Money = { amount: number; currency: string };

export function expenseFunding(e: Pick<Expense, "fundedBy">): ExpenseFunding {
  // Older expenses predate funding sources; they all meant "I paid this".
  return e.fundedBy ?? "personal";
}

export const isReimbursable = (e: Pick<Expense, "fundedBy">) => expenseFunding(e) === "personal";

/** Paid personally and not yet paid back. */
export const isOwed = (e: Pick<Expense, "fundedBy" | "status">) => isReimbursable(e) && e.status === "pending";

/** Stable identity for a person: their member id, or a normalized name for
 * someone without an account (so "Ali" and "ali " are the same person). */
export function personKey(memberId?: string, name?: string): string | null {
  if (memberId) return `m:${memberId}`;
  const n = name?.trim().toLowerCase();
  return n ? `n:${n}` : null;
}

export const UNASSIGNED = "unassigned";

export function investorKey(i: Pick<Investment, "investorId" | "investorName">): string {
  return personKey(i.investorId, i.investorName) ?? UNASSIGNED;
}

/** Who's owed for a personal expense; null for company-funded ones. */
export function expensePayerKey(e: Pick<Expense, "fundedBy" | "paidById" | "paidByName" | "createdBy">): string | null {
  if (!isReimbursable(e)) return null;
  if (e.paidById || e.paidByName) return personKey(e.paidById, e.paidByName);
  return personKey(e.createdBy);
}

const neg = (m: Money): Money => ({ amount: -m.amount, currency: m.currency });
const money = (m: Money): Money => ({ amount: m.amount, currency: m.currency });

/** Signed movements of the company's funds, ready for formatMixedCurrencyTotal. */
export function fundsMovements(investments: Investment[], expenses: Expense[]): Money[] {
  return [
    ...investments.map(money),
    ...expenses.filter((e) => !isReimbursable(e)).map(neg),
    ...expenses.filter((e) => isReimbursable(e) && e.status === "reimbursed").map(neg),
  ];
}

export const spentFromFunds = (expenses: Expense[]): Money[] =>
  expenses.filter((e) => !isReimbursable(e)).map(money);

export const owedToPeople = (expenses: Expense[]): Money[] => expenses.filter(isOwed).map(money);

export const reimbursedToPeople = (expenses: Expense[]): Money[] =>
  expenses.filter((e) => isReimbursable(e) && e.status === "reimbursed").map(money);

/** Everyone who can be named on a company's money: full workspace members
 * plus co-founders of that company. */
export function companyPeople(members: WorkspaceMember[], companyId: string | undefined): WorkspaceMember[] {
  return members.filter((m) => m.role !== "cofounder" || (companyId && m.companyIds?.includes(companyId)));
}

export interface PersonBalance {
  key: string;
  memberId?: string;
  name: string;
  invested: Money[];
  paidPersonally: Money[];
  reimbursed: Money[];
  owed: Money[];
  /** Fraction of all capital invested, or null when investments span
   * several currencies (no honest single share without FX). */
  share: number | null;
}

/** Per-person breakdown of who put in what and who's owed what. */
export function personBalances(
  investments: Investment[],
  expenses: Expense[],
  members: WorkspaceMember[]
): PersonBalance[] {
  const memberById = new Map(members.map((m) => [m.id, m]));
  const rows = new Map<string, PersonBalance>();

  function row(key: string, memberId?: string, name?: string): PersonBalance {
    let r = rows.get(key);
    if (!r) {
      const member = memberId ? memberById.get(memberId) : undefined;
      r = {
        key,
        memberId,
        name: key === UNASSIGNED ? "Unassigned" : (member?.displayName ?? name?.trim() ?? "Former member"),
        invested: [],
        paidPersonally: [],
        reimbursed: [],
        owed: [],
        share: null,
      };
      rows.set(key, r);
    }
    return r;
  }

  for (const i of investments) row(investorKey(i), i.investorId, i.investorName).invested.push(money(i));
  for (const e of expenses) {
    const key = expensePayerKey(e);
    if (!key) continue;
    const r = e.paidById || e.paidByName ? row(key, e.paidById, e.paidByName) : row(key, e.createdBy);
    r.paidPersonally.push(money(e));
    (e.status === "reimbursed" ? r.reimbursed : r.owed).push(money(e));
  }

  const currencies = new Set(investments.map((i) => i.currency));
  const totalInvested = investments.reduce((s, i) => s + i.amount, 0);
  const sum = (ms: Money[]) => ms.reduce((s, m) => s + m.amount, 0);
  const list = [...rows.values()];
  if (currencies.size === 1 && totalInvested > 0) {
    for (const r of list) r.share = sum(r.invested) / totalInvested;
  }
  return list.sort((a, b) => sum(b.invested) - sum(a.invested) || sum(b.owed) - sum(a.owed) || a.name.localeCompare(b.name));
}
