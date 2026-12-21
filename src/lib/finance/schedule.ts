import { toDateInputValue } from "@/lib/format";
import type { Budget, BudgetPeriod, Expense } from "@/lib/types";
import { sumAmounts } from "./money";

/** Budget periods and recurring expenses: which dates they cover, what's
 * been spent, and which entries are due. Pure, so it can be tested. */

const PERIOD_MONTHS: Record<BudgetPeriod, number> = { monthly: 1, quarterly: 3, yearly: 12 };

/** One period later, on the same day of the month - or the month's last day
 * when it's shorter (31 Jan -> 28 Feb, where plain setMonth gives 3 Mar).
 * `anchor` is the series' first date: it restores the intended day after a
 * short month (28 Feb -> 31 Mar for a series that started on the 31st). */
export function nextPeriodStart(from: number, period: BudgetPeriod, anchor = from): number {
  const date = new Date(from);
  const lastDayOf = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
  const [year, month] = [date.getFullYear(), date.getMonth()];
  // Only a date that was cut short snaps back - one moved by hand stays put.
  const wasCutShort = date.getDate() === lastDayOf(year, month);
  const day = wasCutShort ? Math.max(date.getDate(), new Date(anchor).getDate()) : date.getDate();
  const target = month + PERIOD_MONTHS[period];
  date.setFullYear(year, target, Math.min(day, lastDayOf(year, target)));
  return date.getTime();
}

/** The [start, end) epoch millis a budget covers. */
export function budgetPeriodRange(budget: Pick<Budget, "period" | "periodStart">): [number, number] {
  return [budget.periodStart, nextPeriodStart(budget.periodStart, budget.period)];
}

/** The dates a budget covers, for display: whole months as "Dec 2026" or
 * "Oct – Dec 2026", anything else as full first and last days. */
export function budgetPeriodLabel(budget: Pick<Budget, "period" | "periodStart">): string {
  const [start, end] = budgetPeriodRange(budget);
  const lastDay = new Date(end);
  lastDay.setDate(lastDay.getDate() - 1);
  const wholeMonths = new Date(start).getDate() === 1;
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    ...(wholeMonths ? {} : { day: "numeric" }),
  }).formatRange(start, lastDay);
}

/** Spend counted against a budget: same company, category and currency (no
 * exchange rates here, so another currency can't be added in), dated within
 * the budget's period, whoever paid for it. */
export function budgetActualSpend(
  budget: Pick<Budget, "companyId" | "category" | "currency" | "period" | "periodStart">,
  expenses: Expense[]
): number {
  const [start, end] = budgetPeriodRange(budget);
  return sumAmounts(
    expenses.filter(
      (e) =>
        e.companyId === budget.companyId &&
        e.category === budget.category &&
        e.currency === budget.currency &&
        e.date >= start &&
        e.date < end
    )
  );
}

/** Generated entries get an id derived from what they are, so two people
 * opening Finance at the same moment can't both create the same one. */
export type DueEntry<T> = { id: string; data: T };

type NewBudget = Pick<
  Budget,
  "companyId" | "category" | "period" | "periodStart" | "allocatedAmount" | "currency" | "recurring"
>;

/** The budgets needed for every repeating one to cover `now`, catching up on
 * all missed periods. The latest budget of each company + category +
 * currency + period decides, so unticking "repeats" on it stops the series. */
export function dueBudgets(budgets: Budget[], now: number): DueEntry<NewBudget>[] {
  const series = (b: Budget) => [b.companyId, b.category, b.currency, b.period].join("_");
  const latest = new Map<string, Budget>();
  for (const b of budgets) {
    const current = latest.get(series(b));
    if (!current || b.periodStart > current.periodStart) latest.set(series(b), b);
  }

  const due: DueEntry<NewBudget>[] = [];
  for (const [key, b] of latest) {
    if (!b.recurring) continue;
    let start = nextPeriodStart(b.periodStart, b.period);
    while (start <= now) {
      due.push({
        id: `${key}_${toDateInputValue(start)}`,
        data: {
          companyId: b.companyId,
          category: b.category,
          period: b.period,
          periodStart: start,
          allocatedAmount: b.allocatedAmount,
          currency: b.currency,
          recurring: true,
        },
      });
      start = nextPeriodStart(start, b.period);
    }
  }
  return due;
}

type NewExpense = Omit<Expense, "id" | "workspaceId" | "createdAt" | "updatedAt">;

/** The occurrences every recurring expense still owes up to `now`. A series
 * is identified by its first expense, never by matching titles or amounts.
 * Each occurrence starts unreimbursed and without receipts. */
export function dueExpenses(expenses: Expense[], now: number): DueEntry<NewExpense>[] {
  const byId = new Map(expenses.map((e) => [e.id, e]));
  const latest = new Map<string, Expense>();
  for (const e of expenses) {
    if (!e.recurringInterval) continue;
    const root = e.recurringRootId ?? e.id;
    const current = latest.get(root);
    if (!current || e.date > current.date) latest.set(root, e);
  }

  const due: DueEntry<NewExpense>[] = [];
  for (const [root, e] of latest) {
    const interval = e.recurringInterval!;
    const anchor = byId.get(root)?.date ?? e.date;
    let date = nextPeriodStart(e.date, interval, anchor);
    while (date <= now) {
      due.push({
        id: `${root}_${toDateInputValue(date)}`,
        data: {
          companyId: e.companyId,
          title: e.title,
          projectId: e.projectId,
          vendor: e.vendor,
          category: e.category,
          amount: e.amount,
          currency: e.currency,
          date,
          description: e.description,
          status: "pending",
          fundedBy: e.fundedBy,
          paidById: e.paidById,
          paidByName: e.paidByName,
          recurringInterval: interval,
          recurringRootId: root,
          createdBy: e.createdBy,
        },
      });
      date = nextPeriodStart(date, interval, anchor);
    }
  }
  return due;
}
