"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DatePicker } from "@/components/ui/date-picker";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AttachmentField } from "@/components/finance/attachment-field";
import { PersonField, type PersonValue } from "@/components/finance/person-field";
import { deleteCloudinaryAsset, uploadDocumentToCloudinary } from "@/lib/cloudinary";
import { omitUndefined } from "@/lib/data/firestore-helpers";
import {
  createExpense,
  setExpenseFunding,
  setExpenseProject,
  setExpenseRecurring,
  setExpenseStatus,
  updateExpense,
} from "@/lib/data/expenses";
import { companyPeople, expenseFunding } from "@/lib/finance/ledger";
import { toDateInputValue } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  BUDGET_PERIODS,
  EXPENSE_CATEGORIES,
  EXPENSE_FUNDING,
  EXPENSE_STATUSES,
  type Company,
  type Expense,
  type FinanceAttachment,
  type Project,
  type WorkspaceMember,
} from "@/lib/types";

const schema = z.object({
  companyId: z.string().min(1, "Pick a company"),
  title: z.string().min(1, "Give the expense a name").max(150),
  projectId: z.string(), // "" = not tied to a project
  category: z.enum(["software", "payroll", "marketing", "office", "travel", "legal", "other"]),
  vendor: z.string().optional(),
  amount: z
    .string()
    .min(1, "Amount is required")
    .refine((v) => !isNaN(Number(v)) && Number(v) > 0, "Amount must be greater than 0"),
  currency: z.string().min(1),
  date: z.string().min(1),
  fundedBy: z.enum(["personal", "company"]),
  status: z.enum(["pending", "reimbursed"]),
  // Only read when status is "reimbursed" - always kept populated (defaults
  // to today) so there's nothing to validate conditionally.
  reimbursedAt: z.string().min(1),
  recurring: z.boolean(),
  recurringInterval: z.enum(["monthly", "quarterly", "yearly"]),
  description: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

const NO_PROJECT = "__none";

const emptyDefaults = (companies: Company[]): FormValues => ({
  companyId: companies[0]?.id ?? "",
  title: "",
  projectId: "",
  category: "software",
  vendor: "",
  amount: "",
  currency: companies[0]?.currency ?? "LKR",
  date: toDateInputValue(),
  fundedBy: "personal",
  status: "pending",
  reimbursedAt: toDateInputValue(),
  recurring: false,
  recurringInterval: "monthly",
  description: "",
});

/**
 * Logs money *you* put in on a company's behalf - laid out to follow how
 * someone actually fills it in: which company this was for, what it was (a
 * required name - the thing that makes a list of expenses scannable), how
 * much and when, how it's classified, and where it stands on getting paid
 * back. Description is optional and separate from the name - a place for
 * detail, not the label itself.
 */
export function ExpenseFormDialog({
  open,
  onOpenChange,
  workspaceId,
  memberId,
  members,
  companies,
  projects,
  expense,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  workspaceId: string;
  memberId: string;
  members: WorkspaceMember[];
  companies: Company[];
  /** Projects the expense can be tagged to - filtered to the chosen company. */
  projects: Project[];
  expense?: Expense | null;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [payer, setPayer] = useState<PersonValue>({ memberId });
  const [payerError, setPayerError] = useState<string | null>(null);
  const [receiptFiles, setReceiptFiles] = useState<File[]>([]);
  const [removedReceipts, setRemovedReceipts] = useState<FinanceAttachment[]>([]);
  const isEditing = Boolean(expense);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: emptyDefaults(companies),
  });

  useEffect(() => {
    if (!open) return;
    setReceiptFiles([]);
    setRemovedReceipts([]);
    setPayerError(null);
    setPayer(
      expense?.paidById
        ? { memberId: expense.paidById }
        : expense?.paidByName
          ? { name: expense.paidByName }
          : { memberId: expense?.createdBy ?? memberId }
    );
    if (expense) {
      reset({
        companyId: expense.companyId,
        title: expense.title,
        projectId: expense.projectId ?? "",
        category: expense.category,
        vendor: expense.vendor ?? "",
        amount: String(expense.amount),
        currency: expense.currency,
        date: toDateInputValue(expense.date),
        fundedBy: expenseFunding(expense),
        status: expense.status,
        reimbursedAt: toDateInputValue(expense.reimbursedAt ?? Date.now()),
        recurring: Boolean(expense.recurringInterval),
        recurringInterval: expense.recurringInterval ?? "monthly",
        description: expense.description ?? "",
      });
    } else {
      reset(emptyDefaults(companies));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, expense]);

  /** Uploads every newly staged file, drops any existing receipt the user
   * removed (best-effort Cloudinary cleanup - a hiccup there shouldn't block
   * saving the expense), and returns the full resulting list. */
  async function resolveReceipts(): Promise<FinanceAttachment[]> {
    const uploaded = await Promise.all(
      receiptFiles.map(async (file) => {
        const result = await uploadDocumentToCloudinary(file, `founderos/${workspaceId}/receipts`);
        return {
          url: result.url,
          publicId: result.publicId,
          resourceType: result.resourceType as FinanceAttachment["resourceType"],
          name: file.name,
          size: file.size,
        };
      })
    );
    for (const att of removedReceipts) {
      deleteCloudinaryAsset(att.publicId, att.resourceType).catch(() => {});
    }
    const kept = (expense?.receipts ?? []).filter(
      (att) => !removedReceipts.some((r) => r.publicId === att.publicId)
    );
    return [...kept, ...uploaded];
  }

  async function onSubmit(values: FormValues) {
    const personal = values.fundedBy === "personal";
    if (personal && !payer.memberId && !payer.name?.trim()) {
      setPayerError("Who paid for this?");
      return;
    }
    setPayerError(null);
    const funding = {
      fundedBy: values.fundedBy,
      ...(personal ? (payer.memberId ? { paidById: payer.memberId } : { paidByName: payer.name!.trim() }) : {}),
    };
    // Nothing is owed back on company-funded expenses.
    const status = personal ? values.status : "pending";
    setSubmitting(true);
    try {
      const date = new Date(`${values.date}T00:00:00`).getTime();
      const reimbursedAt = new Date(`${values.reimbursedAt}T00:00:00`).getTime();
      const receipts = await resolveReceipts();
      const newInterval = values.recurring ? values.recurringInterval : undefined;
      if (isEditing && expense) {
        // Status and recurringInterval are each handled separately via
        // setExpenseStatus/setExpenseRecurring, the one place that keeps
        // reimbursedAt/reimbursedBy and recurringInterval clearable via
        // deleteField() - this update can only omit fields, never clear a
        // stored one, so it must never touch either itself.
        const projectId = values.projectId || undefined;
        // Clear a removed project before the main update, and set a new one
        // in the same write as companyId - firestore.rules checks the
        // project belongs to the expense's company.
        if (!projectId && expense.projectId) await setExpenseProject(workspaceId, expense.id, undefined);
        await updateExpense(workspaceId, expense.id, omitUndefined({
          companyId: values.companyId,
          projectId,
          title: values.title,
          category: values.category,
          vendor: values.vendor || undefined,
          amount: Number(values.amount),
          currency: values.currency,
          date,
          description: values.description || undefined,
          receipts,
        }));
        await setExpenseFunding(workspaceId, expense.id, funding);
        // Re-stamps reimbursedAt whenever status just became "reimbursed" or
        // the date was corrected on an expense that already was - the second
        // case is exactly what's otherwise missing: a way to back-date a
        // reimbursement instead of it staying stuck at whenever it was first
        // marked.
        // (setExpenseFunding already reset status for company-funded ones.)
        if (
          personal &&
          (status !== expense.status || (status === "reimbursed" && reimbursedAt !== expense.reimbursedAt))
        ) {
          await setExpenseStatus(workspaceId, expense.id, status, memberId, reimbursedAt);
        }
        if (newInterval !== (expense.recurringInterval ?? undefined)) {
          await setExpenseRecurring(workspaceId, expense.id, newInterval);
        }
        toast.success("Expense updated");
      } else {
        const reimbursedNow = status === "reimbursed";
        await createExpense(workspaceId, omitUndefined({
          companyId: values.companyId,
          projectId: values.projectId || undefined,
          title: values.title,
          category: values.category,
          vendor: values.vendor || undefined,
          amount: Number(values.amount),
          currency: values.currency,
          date,
          status,
          ...funding,
          reimbursedAt: reimbursedNow ? reimbursedAt : undefined,
          reimbursedBy: reimbursedNow ? memberId : undefined,
          recurringInterval: newInterval,
          description: values.description || undefined,
          receipts,
          createdBy: memberId,
        }));
        toast.success("Expense added");
      }
      onOpenChange(false);
    } catch {
      toast.error("Couldn't save the expense. Try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const companyProjects = projects.filter((p) => p.companyId === watch("companyId"));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEditing ? "Edit expense" : "New expense"}</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <div className="space-y-1.5">
            <Label>Company</Label>
            <Select
              value={watch("companyId")}
              onValueChange={(v) => {
                setValue("companyId", v ?? "");
                // A project only belongs to one company.
                if (projects.find((p) => p.id === watch("projectId"))?.companyId !== v) setValue("projectId", "");
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select company">
                  {(v: string) => companies.find((c) => c.id === v)?.name ?? "Select company"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {companies.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {errors.companyId && <p className="text-xs text-danger">{errors.companyId.message}</p>}
          </div>

          {companyProjects.length > 0 && (
            <div className="space-y-1.5">
              <Label>Project (optional)</Label>
              <Select value={watch("projectId") || NO_PROJECT} onValueChange={(v) => setValue("projectId", v === NO_PROJECT || !v ? "" : v)}>
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {(v: string) => (v === NO_PROJECT ? "No specific project" : (projects.find((p) => p.id === v)?.name ?? "No specific project"))}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_PROJECT}>No specific project</SelectItem>
                  {companyProjects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="title">What was it for?</Label>
            <Input id="title" placeholder="AWS hosting, Office rent, Team lunch…" autoFocus {...register("title")} />
            {errors.title && <p className="text-xs text-danger">{errors.title.message}</p>}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="amount">Amount</Label>
              <Input id="amount" type="number" step="0.01" min="0" {...register("amount")} />
              {errors.amount && <p className="text-xs text-danger">{errors.amount.message}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="currency">Currency</Label>
              <Input id="currency" placeholder="LKR" maxLength={3} className="uppercase" {...register("currency")} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Date</Label>
            <DatePicker value={watch("date")} onChange={(v) => setValue("date", v)} />
          </div>

          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <Checkbox
                id="recurring"
                checked={watch("recurring")}
                onCheckedChange={(v) => setValue("recurring", Boolean(v))}
              />
              <Label htmlFor="recurring" className="font-normal">
                Repeat this expense automatically
              </Label>
            </div>
            {watch("recurring") && (
              <Select
                value={watch("recurringInterval")}
                onValueChange={(v) => setValue("recurringInterval", v as FormValues["recurringInterval"])}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {(v: string) => `Every ${BUDGET_PERIODS.find((p) => p.value === v)?.label.toLowerCase() ?? v}`}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {BUDGET_PERIODS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      Every {p.label.toLowerCase()}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Category</Label>
              <Select
                value={watch("category")}
                onValueChange={(v) => setValue("category", v as FormValues["category"])}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {(v: string) => EXPENSE_CATEGORIES.find((c) => c.value === v)?.label ?? v}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {EXPENSE_CATEGORIES.map((c) => (
                    <SelectItem key={c.value} value={c.value}>
                      {c.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="vendor">Vendor (optional)</Label>
              <Input id="vendor" placeholder="Who was this paid to?" {...register("vendor")} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label>Paid from</Label>
            <div className="grid grid-cols-2 gap-2">
              {EXPENSE_FUNDING.map((f) => (
                <button
                  key={f.value}
                  type="button"
                  onClick={() => setValue("fundedBy", f.value)}
                  className={cn(
                    "rounded-lg border p-2 text-left transition-colors",
                    watch("fundedBy") === f.value
                      ? "border-primary bg-primary/5"
                      : "border-border hover:border-border-hover"
                  )}
                >
                  <p className="text-sm font-medium">{f.label}</p>
                  <p className="text-xs text-muted-foreground">{f.hint}</p>
                </button>
              ))}
            </div>
          </div>

          {watch("fundedBy") === "personal" && (
            <>
              <div className="space-y-1.5">
                <PersonField
                  label="Who paid?"
                  people={companyPeople(members, watch("companyId"))}
                  value={payer}
                  onChange={setPayer}
                />
                {payerError && <p className="text-xs text-danger">{payerError}</p>}
              </div>

              <div className="space-y-1.5">
                <Label>Reimbursement</Label>
                <Select
                  value={watch("status")}
                  onValueChange={(v) => setValue("status", v as FormValues["status"])}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue>
                      {(v: string) => EXPENSE_STATUSES.find((s) => s.value === v)?.label ?? v}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {EXPENSE_STATUSES.map((s) => (
                      <SelectItem key={s.value} value={s.value}>
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {watch("status") === "reimbursed" && (
                <div className="space-y-1.5">
                  <Label>Reimbursed on</Label>
                  <DatePicker value={watch("reimbursedAt")} onChange={(v) => setValue("reimbursedAt", v)} />
                </div>
              )}
            </>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="description">Description (optional)</Label>
            <Textarea
              id="description"
              placeholder="Any extra detail - what it covered, why, who approved it…"
              rows={2}
              {...register("description")}
            />
          </div>

          <AttachmentField
            label="Receipts (optional)"
            existing={(expense?.receipts ?? []).filter(
              (att) => !removedReceipts.some((r) => r.publicId === att.publicId)
            )}
            onRemoveExisting={(att) => setRemovedReceipts((prev) => [...prev, att])}
            files={receiptFiles}
            onFilesChange={setReceiptFiles}
          />

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Saving…" : isEditing ? "Save changes" : "Add expense"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
