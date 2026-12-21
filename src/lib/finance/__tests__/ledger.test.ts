import { describe, expect, it } from "vitest";
import { formatCurrency, formatMixedCurrencyTotal } from "@/lib/format";
import { EXPENSE_CATEGORIES, type Expense, type Investment, type WorkspaceMember } from "@/lib/types";
import { fundsMovements, owedToPeople, personBalances, reimbursedToPeople } from "../ledger";
import { mainCurrency, sumAmounts } from "../money";

const inv = (amount: number, investorId?: string, currency = "LKR") => ({ amount, currency, investorId }) as Investment;
const exp = (amount: number, o: Partial<Expense> = {}) =>
  ({ amount, currency: "LKR", status: "pending", createdBy: "ann", ...o }) as Expense;
const members = [
  { id: "ann", displayName: "Ann" },
  { id: "bob", displayName: "Bob" },
] as WorkspaceMember[];

describe("company funds", () => {
  const investments = [inv(1000, "ann"), inv(500, "bob")];
  const expenses = [
    exp(200, { fundedBy: "company" }),
    exp(100, { fundedBy: "personal", paidById: "bob" }),
    exp(50, { fundedBy: "personal", paidById: "bob", status: "reimbursed" }),
    exp(25), // logged before funding sources existed: paid by whoever logged it
  ];

  it("available = invested - spent from funds - reimbursed", () => {
    expect(sumAmounts(fundsMovements(investments, expenses))).toBe(1500 - 200 - 50);
  });

  it("splits all spending into funds, reimbursed and still owed", () => {
    expect(sumAmounts(owedToPeople(expenses))).toBe(125);
    expect(sumAmounts(reimbursedToPeople(expenses))).toBe(50);
    expect(sumAmounts(expenses)).toBe(200 + 50 + 125);
  });

  it("agrees person by person with the totals", () => {
    const [ann, bob] = personBalances(investments, expenses, members);
    expect([ann.name, bob.name]).toEqual(["Ann", "Bob"]);
    expect([ann.share, bob.share].map((s) => Math.round(s! * 1000))).toEqual([667, 333]);
    expect([ann.owed, bob.owed].map(sumAmounts)).toEqual([25, 100]);
    expect(sumAmounts(bob.reimbursed)).toBe(50);
  });

  it("gives no share across currencies", () => {
    expect(personBalances([inv(1, "ann"), inv(1, "bob", "USD")], [], members).every((b) => b.share === null)).toBe(true);
  });
});

describe("amounts", () => {
  it("shows cents only when there are some", () => {
    expect(formatCurrency(9.99, "USD")).toBe("$9.99");
    expect(formatCurrency(1500, "USD")).toBe("$1,500");
    expect(formatCurrency(0.5, "USD")).toBe("$0.50");
  });

  it("never adds different currencies together", () => {
    expect(formatMixedCurrencyTotal([exp(5, { currency: "USD" }), exp(0.1, { currency: "EUR" }), exp(0.2, { currency: "EUR" })])).toBe("$5 + €0.30");
  });

  it("picks the most used currency for charts", () => {
    expect(mainCurrency([exp(1), exp(1), exp(9e9, { currency: "USD" })])).toBe("LKR");
    expect(mainCurrency([])).toBe("LKR");
  });
});

it("has unique categories, food included", () => {
  const values = EXPENSE_CATEGORIES.map((c) => c.value);
  expect(new Set(values).size).toBe(values.length);
  expect(values).toContain("food");
  // Already stored on existing records.
  expect(values).toEqual(expect.arrayContaining(["software", "payroll", "marketing", "office", "travel", "legal", "other"]));
});
