import { describe, expect, it } from "vitest";
import type { Budget, Expense } from "@/lib/types";
import { budgetActualSpend, budgetPeriodLabel, budgetPeriodRange, dueBudgets, dueExpenses, nextPeriodStart } from "../schedule";

const day = (y: number, m: number, d: number) => new Date(y, m - 1, d).getTime();
const budget = (o: Partial<Budget> = {}) =>
  ({ id: "b", companyId: "a", category: "food", currency: "LKR", period: "monthly", periodStart: day(2026, 1, 1), allocatedAmount: 100, recurring: true, ...o }) as Budget;
const expense = (o: Partial<Expense> = {}) =>
  ({ id: "e", companyId: "a", category: "food", currency: "LKR", amount: 10, date: day(2026, 1, 15), status: "pending", title: "t", createdBy: "u", ...o }) as Expense;

describe("nextPeriodStart", () => {
  it("keeps the day of the month", () => {
    expect(nextPeriodStart(day(2026, 1, 15), "monthly")).toBe(day(2026, 2, 15));
    expect(nextPeriodStart(day(2026, 11, 15), "quarterly")).toBe(day(2027, 2, 15));
    expect(nextPeriodStart(day(2026, 3, 1), "yearly")).toBe(day(2027, 3, 1));
  });

  it("uses the last day of shorter months instead of spilling over", () => {
    expect(nextPeriodStart(day(2026, 1, 31), "monthly")).toBe(day(2026, 2, 28));
    expect(nextPeriodStart(day(2028, 2, 29), "yearly")).toBe(day(2029, 2, 28));
  });

  it("returns to the original day after a short month", () => {
    expect(nextPeriodStart(day(2026, 2, 28), "monthly", day(2026, 1, 31))).toBe(day(2026, 3, 31));
    expect(nextPeriodStart(day(2026, 3, 10), "monthly", day(2026, 1, 31))).toBe(day(2026, 4, 10));
  });
});

describe("budget spend", () => {
  it("covers its period from the first day up to, not including, the next", () => {
    expect(budgetPeriodRange(budget())).toEqual([day(2026, 1, 1), day(2026, 2, 1)]);
    const dates = [day(2025, 12, 31), day(2026, 1, 1), day(2026, 1, 31), day(2026, 2, 1)];
    expect(budgetActualSpend(budget(), dates.map((date) => expense({ date })))).toBe(20);
  });

  it("only counts the same company, category and currency, however it was paid", () => {
    const all = [
      expense({ fundedBy: "company" }),
      expense({ fundedBy: "personal", status: "reimbursed" }),
      expense({ companyId: "b" }),
      expense({ category: "rent" }),
      expense({ currency: "USD" }),
    ];
    expect(budgetActualSpend(budget(), all)).toBe(20);
  });

  it("isn't over budget because of floating-point residue", () => {
    expect(budgetActualSpend(budget(), [expense({ amount: 0.1 }), expense({ amount: 0.2 })])).toBe(0.3);
  });
});

describe("dueBudgets", () => {
  const starts = (list: Budget[], now: number) => dueBudgets(list, now).map((d) => d.data.periodStart);

  it("catches up on every missed period", () => {
    expect(starts([budget()], day(2026, 3, 5))).toEqual([day(2026, 2, 1), day(2026, 3, 1)]);
    expect(starts([budget()], day(2026, 1, 31))).toEqual([]);
  });

  it("stops when the latest budget no longer repeats", () => {
    expect(starts([budget(), budget({ periodStart: day(2026, 2, 1), recurring: false })], day(2026, 5, 1))).toEqual([]);
  });

  it("rolls each currency separately", () => {
    const due = dueBudgets([budget(), budget({ currency: "USD", periodStart: day(2026, 2, 1) })], day(2026, 2, 10));
    expect(due.map((d) => d.data.currency)).toEqual(["LKR"]);
  });
});

describe("dueExpenses", () => {
  const rent = expense({ id: "r", recurringInterval: "monthly", date: day(2026, 1, 31), status: "reimbursed", reimbursedAt: 1, receipts: [{ name: "x", size: 1 }] });

  it("bills month-end costs at each month's end", () => {
    const due = dueExpenses([rent], day(2026, 4, 30));
    expect(due.map((d) => d.data.date)).toEqual([day(2026, 2, 28), day(2026, 3, 31), day(2026, 4, 30)]);
    expect(due.map((d) => d.id)).toEqual(["r_2026-02-28", "r_2026-03-31", "r_2026-04-30"]);
  });

  it("starts each occurrence unpaid and without receipts", () => {
    const [{ data }] = dueExpenses([rent], day(2026, 3, 1));
    expect(data).toMatchObject({ status: "pending", recurringRootId: "r", amount: 10 });
    expect(data).not.toHaveProperty("reimbursedAt");
    expect(data).not.toHaveProperty("receipts");
  });

  it("continues from the latest occurrence", () => {
    const feb = expense({ id: "f", recurringInterval: "monthly", recurringRootId: "r", date: day(2026, 2, 28) });
    expect(dueExpenses([rent, feb], day(2026, 3, 31)).map((d) => d.data.date)).toEqual([day(2026, 3, 31)]);
  });
});

describe("budgetPeriodLabel", () => {
  const label = (period: "monthly" | "quarterly" | "yearly", y: number, m: number, d: number) =>
    budgetPeriodLabel({ period, periodStart: new Date(y, m - 1, d).getTime() }).replace(/\s/g, " ");

  it("names whole months", () => {
    expect(label("monthly", 2026, 12, 1)).toBe("Dec 2026");
    expect(label("quarterly", 2026, 10, 1)).toBe("Oct – Dec 2026");
    expect(label("yearly", 2026, 1, 1)).toBe("Jan – Dec 2026");
  });

  it("gives full dates for a mid-month start", () => {
    expect(label("monthly", 2026, 12, 15)).toBe("Dec 15, 2026 – Jan 14, 2027");
  });
});
