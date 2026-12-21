"use client";

import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CircleCheck,
  Clock,
  Download,
  Landmark,
  MoreHorizontal,
  PiggyBank,
  Plus,
  Repeat,
  Search,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CardGridSkeleton } from "@/components/shared/card-grid-skeleton";
import { EmptyState } from "@/components/shared/empty-state";
import { ScrollableTabStrip } from "@/components/shared/scrollable-tabs";
import { TableSkeleton } from "@/components/shared/table-skeleton";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { AttachmentPreview } from "@/components/finance/attachment-preview";
import { BudgetFormDialog } from "@/components/finance/budget-form-dialog";
import { ExpenseFormDialog } from "@/components/finance/expense-form-dialog";
import { InvestmentFormDialog } from "@/components/finance/investment-form-dialog";
import { MarkReimbursedDialog } from "@/components/finance/mark-reimbursed-dialog";
import { VendorFormDialog } from "@/components/finance/vendor-form-dialog";
import { useAuth } from "@/lib/auth/auth-provider";
import { useCompanies } from "@/lib/data/companies";
import {
  deleteBudget,
  rolloverRecurringBudgets,
  useBudgets,
} from "@/lib/data/budgets";
import { downloadCsv } from "@/lib/csv";
import {
  bulkMarkExpensesReimbursed,
  deleteExpense,
  rolloverRecurringExpenses,
  setExpenseStatus,
  useExpenses,
} from "@/lib/data/expenses";
import { deleteInvestment, setInvestmentStatus, useInvestments } from "@/lib/data/investments";
import { useMembers } from "@/lib/data/members";
import { useProjects } from "@/lib/data/projects";
import {
  expensePayerKey,
  fundsMovements,
  isOwed,
  isReimbursable,
  investorKey,
  owedToPeople,
  personBalances,
  UNASSIGNED,
  type PersonBalance,
} from "@/lib/finance/ledger";
import { budgetActualSpend, budgetPeriodLabel, budgetPeriodRange } from "@/lib/finance/schedule";
import { deleteVendor, useVendors } from "@/lib/data/vendors";
import { formatCurrency, formatDate, formatMixedCurrencyTotal, toDateInputValue } from "@/lib/format";
import { scrollMainToTop } from "@/lib/scroll";
import { DATE_RANGE_PRESETS, dateRangePresetBounds, type DateRangePreset } from "@/lib/date-range";
import type {
  Budget,
  Company,
  Expense,
  ExpenseStatus,
  Investment,
  InvestmentStatus,
  Vendor,
  WorkspaceMember,
} from "@/lib/types";
import {
  BUDGET_PERIODS,
  EXPENSE_CATEGORIES,
  EXPENSE_STATUSES,
  INVESTMENT_STATUSES,
  INVESTMENT_TYPES,
} from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace/workspace-provider";

const EXPENSE_STATUS_STYLES: Record<ExpenseStatus, string> = {
  pending: "bg-warning/10 text-warning",
  reimbursed: "bg-success/10 text-success",
};

function ExpenseStatusBadge({ expense }: { expense: Expense }) {
  if (!isReimbursable(expense)) {
    return (
      <span className="inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary ring-1 ring-inset ring-current/15">
        <span className="size-1.5 shrink-0 rounded-full bg-current" />
        Company funds
      </span>
    );
  }
  const status: ExpenseStatus = expense.status;
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ring-current/15",
        EXPENSE_STATUS_STYLES[status]
      )}
    >
      <span className="size-1.5 shrink-0 rounded-full bg-current" />
      {EXPENSE_STATUSES.find((s) => s.value === status)?.label ?? status}
    </span>
  );
}

/** Whether a budget's *current* period (the one covering right now, not a
 * past or future one) is over its allocation - a budget that was over
 * budget three months ago shouldn't keep nagging forever. */
function isCurrentPeriodOverBudget(
  budget: Pick<Budget, "companyId" | "category" | "currency" | "period" | "periodStart" | "allocatedAmount">,
  expenses: Expense[],
  now = Date.now()
): boolean {
  const [start, end] = budgetPeriodRange(budget);
  if (now < start || now >= end) return false;
  return budgetActualSpend(budget, expenses) > budget.allocatedAmount;
}

/** Secondary text next to the status badge: when/by whom a reimbursed
 * expense was actually paid back. Nothing is shown for pending expenses -
 * the badge alone is enough there. */
function ExpenseStatusHint({
  expense,
  memberById,
}: {
  expense: Expense;
  memberById: Map<string, WorkspaceMember>;
}) {
  if (expense.status !== "reimbursed" || !expense.reimbursedAt) return null;
  const by = expense.reimbursedBy ? memberById.get(expense.reimbursedBy)?.displayName : undefined;
  return (
    <span className="text-xs text-muted-foreground-2" title={by ? `Reimbursed by ${by}` : undefined}>
      {formatDate(expense.reimbursedAt)}
    </span>
  );
}

type ExpenseSortState = { key: "date" | "amount"; dir: "asc" | "desc" } | null;

/** Clickable column header that toggles the Expenses table's sort: click
 * cycles unsorted -> desc -> asc -> unsorted (back to the underlying
 * Firestore date-desc order) for that column, switching to a fresh desc
 * sort if a different column is clicked while one is active. */
function ExpenseSortHeader({
  label,
  sortKey,
  sort,
  onSort,
  align = "left",
}: {
  label: string;
  sortKey: "date" | "amount";
  sort: ExpenseSortState;
  onSort: (key: "date" | "amount") => void;
  align?: "left" | "right";
}) {
  const active = sort?.key === sortKey;
  const Icon = active ? (sort.dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground",
        align === "right" && "flex-row-reverse"
      )}
    >
      {label}
      <Icon className={cn("size-3", active && "text-foreground")} />
    </button>
  );
}

const INVESTMENT_STATUS_STYLES: Record<InvestmentStatus, string> = {
  active: "bg-primary/10 text-primary",
  exited: "bg-success/10 text-success",
  written_off: "bg-danger/10 text-danger",
};

function InvestmentStatusBadge({ status }: { status: InvestmentStatus }) {
  return (
    <span
      className={cn(
        "inline-flex w-fit items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ring-current/15",
        INVESTMENT_STATUS_STYLES[status]
      )}
    >
      <span className="size-1.5 shrink-0 rounded-full bg-current" />
      {INVESTMENT_STATUSES.find((s) => s.value === status)?.label ?? status}
    </span>
  );
}

/**
 * Finance UI, shared between the workspace-wide /finance page (no `company`
 * - shows a company filter and a Company column throughout) and a single
 * company's detail-page Finance tab (`company` set - pre-scoped, no filter,
 * no Company column). See the de-dup plan for the full list of what differs
 * between the two modes and why.
 */
export function FinancePanel({ company }: { company?: Company }) {
  const { user } = useAuth();
  const { workspace, role } = useWorkspace();
  const workspaceId = workspace?.id ?? null;
  // canManageFinance in firestore.rules, plus co-founders (whom the rules
  // limit to their own companies).
  const canEdit = role === "owner" || role === "admin" || role === "accountant" || role === "cofounder";

  const { data: allCompanies } = useCompanies(workspaceId);
  const companies = useMemo(() => (company ? [company] : allCompanies), [company, allCompanies]);
  const { data: expenses, loading: expensesLoading } = useExpenses(workspaceId, company?.id);
  const { data: budgets, loading: budgetsLoading } = useBudgets(workspaceId, company?.id);
  const { data: allVendors, loading: vendorsLoading } = useVendors(workspaceId);
  const vendors = useMemo(
    () => (company ? allVendors.filter((v) => v.companyId === company.id) : allVendors),
    [allVendors, company]
  );
  const { data: investments, loading: investmentsLoading } = useInvestments(workspaceId, company?.id);
  const { data: members } = useMembers(workspaceId);
  const { data: projects } = useProjects(workspaceId, company?.id);
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const [companyFilter, setCompanyFilter] = useState<string>("all");

  const [expenseDialogOpen, setExpenseDialogOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [budgetDialogOpen, setBudgetDialogOpen] = useState(false);
  const [editingBudget, setEditingBudget] = useState<Budget | null>(null);
  const [vendorDialogOpen, setVendorDialogOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<Vendor | null>(null);
  const [investmentDialogOpen, setInvestmentDialogOpen] = useState(false);
  const [editingInvestment, setEditingInvestment] = useState<Investment | null>(null);
  const [selectedExpenseIds, setSelectedExpenseIds] = useState<Set<string>>(new Set());
  // Expense id(s) awaiting a reimbursed-on date in MarkReimbursedDialog - a
  // single id from a row's "Reimbursed" button, or several from the bulk
  // action, but either way one confirm flow instead of stamping `now()`
  // immediately on click.
  const [reimburseTargetIds, setReimburseTargetIds] = useState<string[] | null>(null);

  // Expenses-tab-only findability controls - unlike companyFilter, these
  // never touch the Overview totals or the other tabs, only what's listed
  // (and exportable/selectable) in the Expenses table below.
  const [expenseSearch, setExpenseSearch] = useState("");
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<string>("all");
  const [expenseStatusFilter, setExpenseStatusFilter] = useState<string>("all");
  const [expenseProjectFilter, setExpenseProjectFilter] = useState<string>("all");
  const [expenseDateRange, setExpenseDateRange] = useState<DateRangePreset>("all");
  const [expenseSort, setExpenseSort] = useState<ExpenseSortState>(null);

  const companyById = useMemo(() => new Map(companies.map((c) => [c.id, c])), [companies]);
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  // When `company` is set, expenses/budgets/investments are already
  // Firestore-scoped to it (see the hooks above) and this is a no-op
  // passthrough; when it's not, this applies the workspace-wide page's
  // companyFilter dropdown - one unified name downstream either way.
  const scopedExpenses = useMemo(
    () => (company || companyFilter === "all" ? expenses : expenses.filter((e) => e.companyId === companyFilter)),
    [expenses, company, companyFilter]
  );
  const scopedBudgets = useMemo(
    () => (company || companyFilter === "all" ? budgets : budgets.filter((b) => b.companyId === companyFilter)),
    [budgets, company, companyFilter]
  );
  const scopedVendors = useMemo(
    () => (company || companyFilter === "all" ? vendors : vendors.filter((v) => v.companyId === companyFilter)),
    [vendors, company, companyFilter]
  );
  const scopedInvestments = useMemo(
    () =>
      company || companyFilter === "all" ? investments : investments.filter((i) => i.companyId === companyFilter),
    [investments, company, companyFilter]
  );

  const expenseFiltersActive =
    expenseSearch.trim() !== "" ||
    expenseCategoryFilter !== "all" ||
    expenseStatusFilter !== "all" ||
    expenseProjectFilter !== "all" ||
    expenseDateRange !== "all";
  const visibleExpenses = useMemo(() => {
    let list = scopedExpenses;
    if (expenseCategoryFilter !== "all") list = list.filter((e) => e.category === expenseCategoryFilter);
    if (expenseProjectFilter === "none") list = list.filter((e) => !e.projectId);
    else if (expenseProjectFilter !== "all") list = list.filter((e) => e.projectId === expenseProjectFilter);
    if (expenseStatusFilter === "company") list = list.filter((e) => !isReimbursable(e));
    else if (expenseStatusFilter !== "all")
      list = list.filter((e) => isReimbursable(e) && e.status === expenseStatusFilter);
    const bounds = dateRangePresetBounds(expenseDateRange);
    if (bounds) list = list.filter((e) => e.date >= bounds[0] && e.date < bounds[1]);
    const q = expenseSearch.trim().toLowerCase();
    if (q) {
      list = list.filter((e) =>
        [e.title, e.description, e.vendor].some((f) => f?.toLowerCase().includes(q))
      );
    }
    if (expenseSort) {
      const { key, dir } = expenseSort;
      list = [...list].sort((a, b) => {
        const diff = key === "date" ? a.date - b.date : a.amount - b.amount;
        return dir === "asc" ? diff : -diff;
      });
    }
    return list;
  }, [
    scopedExpenses,
    expenseCategoryFilter,
    expenseStatusFilter,
    expenseProjectFilter,
    expenseDateRange,
    expenseSearch,
    expenseSort,
  ]);
  function toggleExpenseSort(key: "date" | "amount") {
    setExpenseSort((prev) => {
      if (!prev || prev.key !== key) return { key, dir: "desc" };
      return prev.dir === "desc" ? { key, dir: "asc" } : null;
    });
  }
  // Only pending rows in the currently visible (filtered/searched) set are
  // ever selectable (see the row checkbox below), so a stale id from a
  // filter change just quietly drops out here rather than needing an effect
  // to prune selectedExpenseIds on every filter change.
  const selectedPendingIds = useMemo(
    () =>
      visibleExpenses
        .filter((e) => isOwed(e) && selectedExpenseIds.has(e.id))
        .map((e) => e.id),
    [visibleExpenses, selectedExpenseIds]
  );
  const selectablePendingIds = useMemo(
    () => visibleExpenses.filter(isOwed).map((e) => e.id),
    [visibleExpenses]
  );

  // Each of these sums expenses/investments that can each carry their own
  // `currency` (not necessarily the company's default) - formatMixedCurrencyTotal
  // keeps every currency's subtotal separately visible instead of silently
  // adding incompatible amounts into one misleading number (see its doc
  // comment). A single-currency selection collapses to one formatted amount,
  // same as before.
  const totalSpent = useMemo(() => formatMixedCurrencyTotal(scopedExpenses), [scopedExpenses]);
  const pendingReimbursement = useMemo(() => formatMixedCurrencyTotal(owedToPeople(scopedExpenses)), [scopedExpenses]);
  const totalInvested = useMemo(() => formatMixedCurrencyTotal(scopedInvestments), [scopedInvestments]);
  const availableFunds = useMemo(
    () => formatMixedCurrencyTotal(fundsMovements(scopedInvestments, scopedExpenses)),
    [scopedInvestments, scopedExpenses]
  );
  const balances = useMemo(
    () => personBalances(scopedInvestments, scopedExpenses, members),
    [scopedInvestments, scopedExpenses, members]
  );
  const balanceByKey = useMemo(() => new Map(balances.map((b) => [b.key, b])), [balances]);

  // Runs once per mount, not on every budgets/expenses refetch
  // (rolloverRecurringBudgets/rolloverRecurringExpenses are idempotent, so a
  // re-run would just be a wasted no-op check, not a bug - the ref guards
  // are purely to avoid that redundant work).
  const budgetRolloverRanRef = useRef(false);
  useEffect(() => {
    if (!workspaceId || !canEdit || budgetsLoading || budgetRolloverRanRef.current) return;
    budgetRolloverRanRef.current = true;
    rolloverRecurringBudgets(workspaceId, budgets).catch(() => {});
  }, [workspaceId, canEdit, budgetsLoading, budgets]);
  const expenseRolloverRanRef = useRef(false);
  useEffect(() => {
    if (!workspaceId || !canEdit || expensesLoading || expenseRolloverRanRef.current) return;
    expenseRolloverRanRef.current = true;
    rolloverRecurringExpenses(workspaceId, expenses).catch(() => {});
  }, [workspaceId, canEdit, expensesLoading, expenses]);

  // Proactive nudge for budgets already over allocation *this* period - the
  // in-tab "Over budget" badge only helps if you open the Budgets tab.
  // Fires once per mount (see budgetRolloverRanRef above for why a ref
  // guard instead of a dependency-driven re-check).
  const overBudgetToastRanRef = useRef(false);
  useEffect(() => {
    if (budgetsLoading || expensesLoading || overBudgetToastRanRef.current) return;
    overBudgetToastRanRef.current = true;
    const overBudgetNow = budgets.filter((b) => isCurrentPeriodOverBudget(b, expenses));
    if (overBudgetNow.length === 0) return;
    if (overBudgetNow.length === 1) {
      const b = overBudgetNow[0];
      const companyName = company ? company.name : (companyById.get(b.companyId)?.name ?? "A company");
      const categoryLabel = EXPENSE_CATEGORIES.find((c) => c.value === b.category)?.label ?? b.category;
      toast.warning(`${companyName}'s ${categoryLabel} budget is over allocation this period`);
    } else if (company) {
      toast.warning(`${overBudgetNow.length} of ${company.name}'s budgets are over allocation this period`);
    } else {
      toast.warning(`${overBudgetNow.length} budgets are over allocation this period`);
    }
  }, [budgetsLoading, expensesLoading, budgets, expenses, company, companyById]);

  async function handleDeleteExpense(expense: Expense) {
    if (!workspaceId) return;
    await deleteExpense(workspaceId, expense.id, expense.receipts);
    toast.success("Expense deleted");
  }
  /** Runs once a reimbursed-on date is confirmed in MarkReimbursedDialog for
   * whatever id(s) are currently in reimburseTargetIds. */
  async function handleConfirmReimbursed(reimbursedAt: number) {
    if (!workspaceId || !reimburseTargetIds) return;
    const ids = reimburseTargetIds;
    if (ids.length > 1) {
      await bulkMarkExpensesReimbursed(workspaceId, ids, user?.uid, reimbursedAt);
      setSelectedExpenseIds(new Set());
    } else {
      await setExpenseStatus(workspaceId, ids[0], "reimbursed", user?.uid, reimbursedAt);
    }
    toast.success(`${ids.length} expense${ids.length === 1 ? "" : "s"} marked as reimbursed`);
  }
  function toggleSelectAllPending() {
    setSelectedExpenseIds((prev) => {
      const allSelected = selectablePendingIds.every((id) => prev.has(id));
      return allSelected ? new Set() : new Set(selectablePendingIds);
    });
  }
  function toggleExpenseSelected(id: string) {
    setSelectedExpenseIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  function clearExpenseFilters() {
    setExpenseSearch("");
    setExpenseCategoryFilter("all");
    setExpenseStatusFilter("all");
    setExpenseProjectFilter("all");
    setExpenseDateRange("all");
  }
  /** Exports exactly what's currently listed - same search/category/status/
   * date-range/sort the table is showing, so what you export matches what
   * you were looking at. */
  function handleExportExpenses() {
    const header = company
      ? ["Date", "Title", "Project", "Category", "Vendor", "Paid from", "Paid by", "Status", "Currency", "Amount", "Logged by", "Description"]
      : ["Date", "Company", "Title", "Project", "Category", "Vendor", "Paid from", "Paid by", "Status", "Currency", "Amount", "Logged by", "Description"];
    downloadCsv(
      company
        ? `${company.name}-expenses-${toDateInputValue()}.csv`
        : `expenses-${toDateInputValue()}.csv`,
      header,
      visibleExpenses.map((e) => {
        const row: (string | number)[] = [toDateInputValue(e.date)];
        if (!company) row.push(companyById.get(e.companyId)?.name ?? "");
        row.push(
          e.title,
          (e.projectId && projectById.get(e.projectId)?.name) || "",
          EXPENSE_CATEGORIES.find((c) => c.value === e.category)?.label ?? e.category,
          e.vendor ?? "",
          isReimbursable(e) ? "Paid personally" : "Company funds",
          isReimbursable(e) ? (balanceByKey.get(expensePayerKey(e) ?? "")?.name ?? "") : "",
          isReimbursable(e) ? (EXPENSE_STATUSES.find((s) => s.value === e.status)?.label ?? e.status) : "",
          e.currency,
          e.amount,
          memberById.get(e.createdBy)?.displayName ?? "",
          e.description ?? ""
        );
        return row;
      })
    );
  }
  async function handleDeleteBudget(id: string) {
    if (!workspaceId) return;
    await deleteBudget(workspaceId, id);
    toast.success("Budget deleted");
  }
  async function handleDeleteVendor(id: string) {
    if (!workspaceId) return;
    await deleteVendor(workspaceId, id);
    toast.success("Vendor deleted");
  }
  async function handleDeleteInvestment(investment: Investment) {
    if (!workspaceId) return;
    await deleteInvestment(workspaceId, investment.id, investment.documents);
    toast.success("Investment deleted");
  }
  async function handleMarkInvestmentStatus(id: string, status: "exited" | "written_off") {
    if (!workspaceId) return;
    await setInvestmentStatus(workspaceId, id, status);
    toast.success(status === "exited" ? "Marked as exited" : "Marked as written off");
  }

  return (
    <>
      {!company && (
        <PageHeader
          title="Finance"
          description="What you've put into each company - expenses, reimbursement status, investments, budgets, and vendors."
          actions={
            companies.length > 0 && (
              <Select value={companyFilter} onValueChange={(v) => setCompanyFilter(v ?? "all")}>
                <SelectTrigger className="w-44">
                  <SelectValue placeholder="All companies">
                    {(v: string) =>
                      v === "all" ? "All companies" : companyById.get(v)?.name ?? "All companies"
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All companies</SelectItem>
                  {companies.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )
          }
        />
      )}

      <div className="min-w-0 flex-1 space-y-6 p-4 lg:p-6">
        <Tabs defaultValue="overview" onValueChange={scrollMainToTop}>
          <ScrollableTabStrip className="-mx-4 px-4 lg:mx-0 lg:px-0">
            <TabsList className="w-max sm:w-fit">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="expenses">Expenses</TabsTrigger>
              <TabsTrigger value="budgets">Budgets</TabsTrigger>
              <TabsTrigger value="investments">Investments</TabsTrigger>
              <TabsTrigger value="vendors">Vendors</TabsTrigger>
            </TabsList>
          </ScrollableTabStrip>

          {/* ---------------- Overview ---------------- */}
          <TabsContent value="overview" className="mt-4 space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <StatCard
                label="Total Invested"
                value={totalInvested}
                icon={Landmark}
                accent="text-analytics-purple"
                accentBg="bg-analytics-purple/10"
                loading={investmentsLoading}
              />
              <StatCard
                label="Available Funds"
                value={availableFunds}
                icon={CircleCheck}
                accent="text-success"
                accentBg="bg-success/10"
                loading={investmentsLoading || expensesLoading}
              />
              <StatCard
                label="Owed to People"
                value={pendingReimbursement}
                icon={Clock}
                accent="text-warning"
                accentBg="bg-warning/10"
                loading={expensesLoading}
              />
              <StatCard
                label="Total Spent"
                value={totalSpent}
                icon={Wallet}
                accent="text-danger"
                accentBg="bg-danger/10"
                loading={expensesLoading}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Available funds = money invested, minus expenses paid from company funds, minus reimbursements paid
              back to people.
            </p>
            {!investmentsLoading && !expensesLoading && balances.length > 0 && <PeopleBalances balances={balances} />}
          </TabsContent>

          {/* ---------------- Expenses ---------------- */}
          <TabsContent value="expenses" className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {canEdit && selectedPendingIds.length > 0 ? (
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-medium">
                    {selectedPendingIds.length} selected
                  </span>
                  <Button size="sm" className="gap-1.5" onClick={() => setReimburseTargetIds(selectedPendingIds)}>
                    <CircleCheck className="size-4" />
                    Mark reimbursed
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setSelectedExpenseIds(new Set())}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {expenseFiltersActive
                    ? `${visibleExpenses.length} of ${scopedExpenses.length} expense${scopedExpenses.length === 1 ? "" : "s"}`
                    : `${scopedExpenses.length} expense${scopedExpenses.length === 1 ? "" : "s"}`}
                </p>
              )}
              <div className="flex items-center gap-2">
                {scopedExpenses.length > 0 && (
                  <Button variant="outline" size="sm" className="gap-1.5" onClick={handleExportExpenses}>
                    <Download className="size-4" />
                    Export
                  </Button>
                )}
                {canEdit && (
                  <Button
                    size="sm"
                    className="gap-1.5"
                    onClick={() => {
                      setEditingExpense(null);
                      setExpenseDialogOpen(true);
                    }}
                  >
                    <Plus className="size-4" />
                    New expense
                  </Button>
                )}
              </div>
            </div>

            {scopedExpenses.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-40 flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={expenseSearch}
                    onChange={(e) => setExpenseSearch(e.target.value)}
                    placeholder="Search title, description, vendor…"
                    className="pl-8"
                  />
                </div>
                <Select value={expenseCategoryFilter} onValueChange={(v) => setExpenseCategoryFilter(v ?? "all")}>
                  <SelectTrigger className="w-48">
                    <SelectValue placeholder="Category">
                      {(v: string) => (v === "all" ? "Category" : EXPENSE_CATEGORIES.find((c) => c.value === v)?.label ?? v)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All categories</SelectItem>
                    {EXPENSE_CATEGORIES.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={expenseStatusFilter} onValueChange={(v) => setExpenseStatusFilter(v ?? "all")}>
                  <SelectTrigger className="w-32">
                    <SelectValue placeholder="Status">
                      {(v: string) =>
                        v === "all"
                          ? "Status"
                          : v === "company"
                            ? "Company funds"
                            : (EXPENSE_STATUSES.find((s) => s.value === v)?.label ?? v)
                      }
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    {EXPENSE_STATUSES.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                    <SelectItem value="company">Company funds</SelectItem>
                  </SelectContent>
                </Select>
                {projects.length > 0 && (
                  <Select value={expenseProjectFilter} onValueChange={(v) => setExpenseProjectFilter(v ?? "all")}>
                    <SelectTrigger className="w-36">
                      <SelectValue placeholder="Project">
                        {(v: string) =>
                          v === "all" ? "Project" : v === "none" ? "No project" : (projectById.get(v)?.name ?? "Project")
                        }
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All projects</SelectItem>
                      <SelectItem value="none">No project</SelectItem>
                      {projects.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <Select value={expenseDateRange} onValueChange={(v) => setExpenseDateRange((v ?? "all") as DateRangePreset)}>
                  <SelectTrigger className="w-32">
                    <SelectValue>
                      {(v: string) => DATE_RANGE_PRESETS.find((p) => p.value === v)?.label ?? v}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {DATE_RANGE_PRESETS.map((p) => (
                      <SelectItem key={p.value} value={p.value}>
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {expenseFiltersActive && (
                  <Button variant="ghost" size="sm" onClick={clearExpenseFilters}>
                    Clear
                  </Button>
                )}
              </div>
            )}

            {expensesLoading ? (
              <TableSkeleton />
            ) : scopedExpenses.length === 0 ? (
              <EmptyState
                icon={Wallet}
                title="No expenses yet"
                description={
                  company
                    ? `Log money you put in on ${company.name}'s behalf to start tracking it.`
                    : "Log money you put in on a company's behalf to start tracking it."
                }
              />
            ) : visibleExpenses.length === 0 ? (
              <EmptyState
                icon={Search}
                title="No expenses match"
                description="Try a different search or clear the filters above."
              />
            ) : (
              <div className="overflow-hidden rounded-xl border border-border shadow-sm">
                <Table>
                  <TableHeader className="bg-surface">
                    <TableRow className="hover:bg-transparent">
                      {canEdit && (
                        <TableHead className="w-8">
                          {selectablePendingIds.length > 0 && (
                            <Checkbox
                              checked={selectablePendingIds.every((id) => selectedExpenseIds.has(id))}
                              onCheckedChange={toggleSelectAllPending}
                              aria-label="Select all pending expenses"
                            />
                          )}
                        </TableHead>
                      )}
                      <TableHead>
                        <ExpenseSortHeader label="Date" sortKey="date" sort={expenseSort} onSort={toggleExpenseSort} />
                      </TableHead>
                      {!company && (
                        <TableHead className="text-xs font-medium text-muted-foreground">Company</TableHead>
                      )}
                      <TableHead className="text-xs font-medium text-muted-foreground">Expense</TableHead>
                      <TableHead className="text-xs font-medium text-muted-foreground">Category</TableHead>
                      <TableHead className="text-xs font-medium text-muted-foreground">Vendor</TableHead>
                      <TableHead className="text-xs font-medium text-muted-foreground">Status</TableHead>
                      <TableHead className="text-right">
                        <ExpenseSortHeader label="Amount" sortKey="amount" sort={expenseSort} onSort={toggleExpenseSort} align="right" />
                      </TableHead>
                      {canEdit && <TableHead />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleExpenses.map((e) => (
                      <TableRow key={e.id} className="hover:bg-secondary/40">
                        {canEdit && (
                          <TableCell className="py-2">
                            {isOwed(e) && (
                              <Checkbox
                                checked={selectedExpenseIds.has(e.id)}
                                onCheckedChange={() => toggleExpenseSelected(e.id)}
                                aria-label={`Select ${e.title || "expense"}`}
                              />
                            )}
                          </TableCell>
                        )}
                        <TableCell className="py-2 text-sm text-muted-foreground">
                          {formatDate(e.date)}
                        </TableCell>
                        {!company && (
                          <TableCell className="py-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="size-2 rounded-full"
                                style={{ backgroundColor: companyById.get(e.companyId)?.color ?? "#71717A" }}
                              />
                              <span className="text-sm">{companyById.get(e.companyId)?.name ?? "—"}</span>
                            </div>
                          </TableCell>
                        )}
                        <TableCell className="max-w-36 py-2 lg:max-w-56">
                          <div className="flex items-center gap-1.5">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">
                                {e.title || e.description || "Untitled expense"}
                              </p>
                              {e.projectId && projectById.get(e.projectId) && (
                                <Link
                                  href={`/projects/${e.projectId}`}
                                  className="block truncate text-xs font-medium text-primary hover:underline"
                                >
                                  {projectById.get(e.projectId)?.name}
                                </Link>
                              )}
                              {e.description && e.title && (
                                <p className="truncate text-xs text-muted-foreground">{e.description}</p>
                              )}
                              {/* Only shown for expenses someone else logged - in a
                                  single-member workspace every row would say "Logged
                                  by You", which is just noise. */}
                              {isReimbursable(e) ? (
                                <p className="truncate text-xs text-muted-foreground-2">
                                  Paid by {balanceByKey.get(expensePayerKey(e) ?? "")?.name ?? "—"}
                                </p>
                              ) : (
                                e.createdBy !== user?.uid &&
                                memberById.get(e.createdBy) && (
                                  <p className="truncate text-xs text-muted-foreground-2">
                                    Logged by {memberById.get(e.createdBy)?.displayName}
                                  </p>
                                )
                              )}
                            </div>
                            {e.recurringInterval && (
                              <span
                                title={`Repeats every ${e.recurringInterval}`}
                                className="shrink-0 text-muted-foreground-2"
                              >
                                <Repeat className="size-3.5" />
                              </span>
                            )}
                            <AttachmentPreview collection="expenses" recordId={e.id} attachments={e.receipts} label="Receipts" />
                          </div>
                        </TableCell>
                        <TableCell className="py-2 text-sm capitalize text-muted-foreground">
                          {EXPENSE_CATEGORIES.find((c) => c.value === e.category)?.label ?? e.category}
                        </TableCell>
                        <TableCell className="py-2 text-sm text-muted-foreground">
                          {e.vendor || "—"}
                        </TableCell>
                        <TableCell className="py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <ExpenseStatusBadge expense={e} />
                            <ExpenseStatusHint expense={e} memberById={memberById} />
                            {canEdit && isOwed(e) && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="h-6 gap-1 px-2 text-xs"
                                onClick={() => setReimburseTargetIds([e.id])}
                              >
                                <CircleCheck className="size-3" />
                                Reimbursed
                              </Button>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="py-2 text-right text-sm font-medium tabular-nums">
                          {formatCurrency(e.amount, e.currency)}
                        </TableCell>
                        {canEdit && (
                          <TableCell className="py-2 text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={<Button variant="ghost" size="icon" className="size-7" aria-label="More actions" />}
                              >
                                <MoreHorizontal className="size-4" />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                  onClick={() => {
                                    setEditingExpense(e);
                                    setExpenseDialogOpen(true);
                                  }}
                                >
                                  Edit
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  variant="destructive"
                                  onClick={() => handleDeleteExpense(e)}
                                >
                                  Delete
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>

          {/* ---------------- Budgets ---------------- */}
          <TabsContent value="budgets" className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {scopedBudgets.length} budget{scopedBudgets.length === 1 ? "" : "s"}
              </p>
              {canEdit && (
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    setEditingBudget(null);
                    setBudgetDialogOpen(true);
                  }}
                >
                  <Plus className="size-4" />
                  New budget
                </Button>
              )}
            </div>

            {budgetsLoading ? (
              <CardGridSkeleton cardClassName="h-36" />
            ) : scopedBudgets.length === 0 ? (
              <EmptyState
                icon={PiggyBank}
                title="No budgets set"
                description={
                  company
                    ? "Allocate what you're willing to put in per category and period, then track it against actual spend."
                    : "Allocate spend per category and period, then track it against actual expenses."
                }
              />
            ) : (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {scopedBudgets.map((b) => {
                  const actual = budgetActualSpend(b, expenses);
                  const pct = b.allocatedAmount > 0 ? (actual / b.allocatedAmount) * 100 : 0;
                  const overBudget = actual > b.allocatedAmount;

                  return (
                    <div
                      key={b.id}
                      className={cn(
                        "relative rounded-xl border bg-card p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md",
                        overBudget ? "border-danger/30 bg-danger/[0.03] hover:border-danger/40" : "border-border hover:border-border-hover"
                      )}
                    >
                      {canEdit && (
                        <div className="absolute right-3 top-3">
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              render={<Button variant="ghost" size="icon" className="size-7" aria-label="More actions" />}
                            >
                              <MoreHorizontal className="size-4" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onClick={() => {
                                  setEditingBudget(b);
                                  setBudgetDialogOpen(true);
                                }}
                              >
                                Edit
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                variant="destructive"
                                onClick={() => handleDeleteBudget(b.id)}
                              >
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      )}
                      {!company && (
                        <div className="flex items-center gap-2 pr-8">
                          <span
                            className="size-2 rounded-full"
                            style={{ backgroundColor: companyById.get(b.companyId)?.color ?? "#71717A" }}
                          />
                          <p className="truncate text-sm font-medium">{companyById.get(b.companyId)?.name ?? "—"}</p>
                        </div>
                      )}
                      <div className={cn("flex items-center gap-2", company ? "pr-8" : "mt-2")}>
                        <span className="rounded-full bg-secondary px-2 py-0.5 text-xs capitalize text-muted-foreground">
                          {EXPENSE_CATEGORIES.find((c) => c.value === b.category)?.label ?? b.category}
                        </span>
                        <span className="rounded-full bg-secondary px-2 py-0.5 text-xs capitalize text-muted-foreground">
                          {BUDGET_PERIODS.find((p) => p.value === b.period)?.label ?? b.period}
                        </span>
                        {b.recurring && (
                          <span
                            className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-xs text-muted-foreground"
                            title="Automatically creates the next period's budget once this one ends"
                          >
                            <Repeat className="size-3" />
                            Repeats
                          </span>
                        )}
                      </div>
                      <p className="mt-3 text-xs text-muted-foreground">{budgetPeriodLabel(b)}</p>
                      <div className="mt-1.5 space-y-1.5">
                        <div className="flex items-baseline justify-between text-sm">
                          <span className={cn("font-semibold", overBudget && "text-danger")}>
                            {formatCurrency(actual, b.currency)}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            of {formatCurrency(b.allocatedAmount, b.currency)}
                          </span>
                        </div>
                        <Progress
                          value={Math.min(pct, 100)}
                          indicatorClassName={overBudget ? "bg-danger" : undefined}
                        />
                        {overBudget && <p className="text-xs font-medium text-danger">Over budget</p>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* ---------------- Investments ---------------- */}
          <TabsContent value="investments" className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {scopedInvestments.length} investment{scopedInvestments.length === 1 ? "" : "s"} ·{" "}
                {totalInvested} invested
              </p>
              {canEdit && (
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    setEditingInvestment(null);
                    setInvestmentDialogOpen(true);
                  }}
                >
                  <Plus className="size-4" />
                  New investment
                </Button>
              )}
            </div>

            {investmentsLoading ? (
              <TableSkeleton />
            ) : scopedInvestments.length === 0 ? (
              <EmptyState
                icon={Landmark}
                title="No investments logged"
                description={company ? `Track capital you've put into ${company.name}.` : "Track capital put into companies and other assets."}
              />
            ) : (
              <div className="overflow-hidden rounded-xl border border-border shadow-sm">
                <Table>
                  <TableHeader className="bg-surface">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="text-xs font-medium text-muted-foreground">Date</TableHead>
                      {!company && (
                        <TableHead className="text-xs font-medium text-muted-foreground">Company</TableHead>
                      )}
                      <TableHead className="text-xs font-medium text-muted-foreground">Investment</TableHead>
                      <TableHead className="text-xs font-medium text-muted-foreground">Status</TableHead>
                      <TableHead className="text-right text-xs font-medium text-muted-foreground">
                        Amount
                      </TableHead>
                      {canEdit && <TableHead />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {scopedInvestments.map((inv) => (
                      <TableRow key={inv.id} className="hover:bg-secondary/40">
                        <TableCell className="py-2 text-sm text-muted-foreground">
                          {formatDate(inv.date)}
                        </TableCell>
                        {!company && (
                          <TableCell className="py-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="size-2 rounded-full"
                                style={{
                                  backgroundColor: companyById.get(inv.companyId)?.color ?? "#71717A",
                                }}
                              />
                              <span className="text-sm">
                                {companyById.get(inv.companyId)?.name ?? "—"}
                              </span>
                            </div>
                          </TableCell>
                        )}
                        <TableCell className="max-w-36 py-2 lg:max-w-56">
                          <div className="flex items-center gap-1.5">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-medium">{inv.description || "Untitled investment"}</p>
                              <p className="truncate text-xs text-muted-foreground">
                                {INVESTMENT_TYPES.find((t) => t.value === inv.type)?.label ?? inv.type}
                                {investorKey(inv) !== UNASSIGNED &&
                                  ` · from ${balanceByKey.get(investorKey(inv))?.name ?? "—"}`}
                              </p>
                            </div>
                            <AttachmentPreview collection="investments" recordId={inv.id} attachments={inv.documents} label="Documents" />
                          </div>
                        </TableCell>
                        <TableCell className="py-2">
                          <InvestmentStatusBadge status={inv.status} />
                        </TableCell>
                        <TableCell className="py-2 text-right text-sm font-medium tabular-nums">
                          {formatCurrency(inv.amount, inv.currency)}
                        </TableCell>
                        {canEdit && (
                          <TableCell className="py-2 text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={<Button variant="ghost" size="icon" className="size-7" aria-label="More actions" />}
                              >
                                <MoreHorizontal className="size-4" />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                  onClick={() => {
                                    setEditingInvestment(inv);
                                    setInvestmentDialogOpen(true);
                                  }}
                                >
                                  Edit
                                </DropdownMenuItem>
                                {inv.status === "active" && (
                                  <>
                                    <DropdownMenuItem onClick={() => handleMarkInvestmentStatus(inv.id, "exited")}>
                                      Mark exited
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => handleMarkInvestmentStatus(inv.id, "written_off")}>
                                      Mark written off
                                    </DropdownMenuItem>
                                  </>
                                )}
                                <DropdownMenuItem
                                  variant="destructive"
                                  onClick={() => handleDeleteInvestment(inv)}
                                >
                                  Delete
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>

          {/* ---------------- Vendors ---------------- */}
          <TabsContent value="vendors" className="mt-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground">
                {scopedVendors.length} vendor{scopedVendors.length === 1 ? "" : "s"}
              </p>
              {canEdit && (
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={() => {
                    setEditingVendor(null);
                    setVendorDialogOpen(true);
                  }}
                >
                  <Plus className="size-4" />
                  New vendor
                </Button>
              )}
            </div>

            {vendorsLoading ? (
              <TableSkeleton />
            ) : scopedVendors.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No vendors yet"
                description="Keep track of who you pay and how to reach them."
              />
            ) : (
              <div className="overflow-hidden rounded-xl border border-border shadow-sm">
                <Table>
                  <TableHeader className="bg-surface">
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="text-xs font-medium text-muted-foreground">Name</TableHead>
                      {!company && (
                        <TableHead className="text-xs font-medium text-muted-foreground">Company</TableHead>
                      )}
                      <TableHead className="text-xs font-medium text-muted-foreground">Category</TableHead>
                      <TableHead className="text-xs font-medium text-muted-foreground">Email</TableHead>
                      <TableHead className="text-xs font-medium text-muted-foreground">Phone</TableHead>
                      <TableHead className="text-xs font-medium text-muted-foreground">Website</TableHead>
                      {canEdit && <TableHead />}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {scopedVendors.map((v) => (
                      <TableRow key={v.id} className="hover:bg-secondary/40">
                        <TableCell className="max-w-36 py-2 text-sm font-medium lg:max-w-none">
                          <span className="block truncate">{v.name}</span>
                        </TableCell>
                        {!company && (
                          <TableCell className="py-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="size-2 rounded-full"
                                style={{ backgroundColor: companyById.get(v.companyId)?.color ?? "#71717A" }}
                              />
                              <span className="text-sm">{companyById.get(v.companyId)?.name ?? "—"}</span>
                            </div>
                          </TableCell>
                        )}
                        <TableCell className="py-2 text-sm text-muted-foreground">
                          {v.category ?? "—"}
                        </TableCell>
                        <TableCell className="py-2 text-sm text-muted-foreground">
                          {v.contactEmail ?? "—"}
                        </TableCell>
                        <TableCell className="py-2 text-sm text-muted-foreground">
                          {v.contactPhone ?? "—"}
                        </TableCell>
                        <TableCell className="max-w-40 truncate py-2 text-sm text-muted-foreground">
                          {v.website ?? "—"}
                        </TableCell>
                        {canEdit && (
                          <TableCell className="py-2 text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                render={<Button variant="ghost" size="icon" className="size-7" aria-label="More actions" />}
                              >
                                <MoreHorizontal className="size-4" />
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                  onClick={() => {
                                    setEditingVendor(v);
                                    setVendorDialogOpen(true);
                                  }}
                                >
                                  Edit
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  variant="destructive"
                                  onClick={() => handleDeleteVendor(v.id)}
                                >
                                  Delete
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>

      {workspace && user && canEdit && (
        <>
          <ExpenseFormDialog
            open={expenseDialogOpen}
            onOpenChange={setExpenseDialogOpen}
            workspaceId={workspace.id}
            memberId={user.uid}
            members={members}
            companies={companies}
            projects={projects}
            expense={editingExpense}
          />
          <BudgetFormDialog
            open={budgetDialogOpen}
            onOpenChange={setBudgetDialogOpen}
            workspaceId={workspace.id}
            companies={companies}
            budget={editingBudget}
          />
          <VendorFormDialog
            open={vendorDialogOpen}
            onOpenChange={setVendorDialogOpen}
            workspaceId={workspace.id}
            companies={companies}
            vendor={editingVendor}
          />
          <InvestmentFormDialog
            open={investmentDialogOpen}
            onOpenChange={setInvestmentDialogOpen}
            workspaceId={workspace.id}
            memberId={user.uid}
            members={members}
            companies={companies}
            investment={editingInvestment}
          />
          <MarkReimbursedDialog
            open={reimburseTargetIds !== null}
            onOpenChange={(v) => !v && setReimburseTargetIds(null)}
            count={reimburseTargetIds?.length ?? 1}
            onConfirm={handleConfirmReimbursed}
          />
        </>
      )}
    </>
  );
}

/** Who put in what: capital invested, money paid out of pocket, and what
 * the company still owes each person. */
function PeopleBalances({ balances }: { balances: PersonBalance[] }) {
  const fmt = (ms: PersonBalance["invested"]) => (ms.length ? formatMixedCurrencyTotal(ms) : "—");
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium">By person</h3>
      <div className="overflow-x-auto rounded-xl border border-border shadow-sm">
        <Table>
          <TableHeader className="bg-surface">
            <TableRow className="hover:bg-transparent">
              <TableHead className="text-xs font-medium text-muted-foreground">Person</TableHead>
              <TableHead className="text-right text-xs font-medium text-muted-foreground">Invested</TableHead>
              <TableHead className="text-right text-xs font-medium text-muted-foreground">Share of capital</TableHead>
              <TableHead className="text-right text-xs font-medium text-muted-foreground">Paid personally</TableHead>
              <TableHead className="text-right text-xs font-medium text-muted-foreground">Reimbursed</TableHead>
              <TableHead className="text-right text-xs font-medium text-muted-foreground">Owed to them</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {balances.map((b) => (
              <TableRow key={b.key} className="hover:bg-secondary/40">
                <TableCell className="py-2 text-sm font-medium">{b.name}</TableCell>
                <TableCell className="py-2 text-right text-sm tabular-nums">{fmt(b.invested)}</TableCell>
                <TableCell className="py-2 text-right text-sm tabular-nums text-muted-foreground">
                  {b.share === null || b.invested.length === 0 ? "—" : `${Math.round(b.share * 1000) / 10}%`}
                </TableCell>
                <TableCell className="py-2 text-right text-sm tabular-nums">{fmt(b.paidPersonally)}</TableCell>
                <TableCell className="py-2 text-right text-sm tabular-nums text-muted-foreground">
                  {fmt(b.reimbursed)}
                </TableCell>
                <TableCell
                  className={cn("py-2 text-right text-sm font-medium tabular-nums", b.owed.length > 0 && "text-warning")}
                >
                  {fmt(b.owed)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
