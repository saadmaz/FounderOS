/**
 * Core domain types. Firestore is schemaless, but every read/write in this
 * app goes through the repository layer (src/lib/data/*), which is typed
 * against these - the UI never sees a raw Firestore document.
 */

export type Role = "owner" | "admin" | "manager" | "employee" | "accountant" | "viewer" | "cofounder";

// "owner" deliberately excluded - bootstrap-only, no owner transfer/assignment
// through the invite or member-management UI.
export const ROLES: { value: Exclude<Role, "owner">; label: string }[] = [
  { value: "admin", label: "Admin" },
  { value: "manager", label: "Manager" },
  { value: "employee", label: "Employee" },
  { value: "accountant", label: "Accountant" },
  { value: "viewer", label: "Viewer" },
];

/** Company-scoped role: full access to the companies in the member's
 * `companyIds`, and nothing else in the workspace. Granted only through a
 * company's People panel, never the workspace-wide invite role picker
 * (which is why it isn't in ROLES above). */
export const COFOUNDER_ROLE_LABEL = "Co-founder";

export function roleLabel(role: Role): string {
  if (role === "cofounder") return COFOUNDER_ROLE_LABEL;
  if (role === "owner") return "Owner";
  return ROLES.find((r) => r.value === role)?.label ?? role;
}

export interface Workspace {
  id: string;
  name: string;
  slug: string;
  createdAt: number;
  createdBy: string;
}

export interface WorkspaceMember {
  id: string; // == Firebase Auth uid
  workspaceId: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: Role;
  /** Set only for role "cofounder": the companies this member can access. */
  companyIds?: string[];
  createdAt: number;
}

export type InviteStatus = "pending" | "accepted" | "revoked";

export interface Invite {
  id: string;
  workspaceId: string;
  workspaceName: string; // denormalized: the invitee isn't a member yet and can't read the workspace doc
  email: string; // lowercased
  role: Exclude<Role, "owner">;
  invitedBy: string; // uid
  invitedByName: string;
  /** Set for co-founder invites: the company the invitee is being added to. */
  companyId?: string;
  companyName?: string;
  status: InviteStatus;
  createdAt: number;
  expiresAt: number;
}

export type CompanyStatus = "active" | "paused" | "archived" | "exploring";
export type CompanyStage = "idea" | "pre-launch" | "launched" | "growth" | "scaling" | "mature";

export type CompanyType =
  | "startup"
  | "company"
  | "agency"
  | "client"
  | "work"
  | "side_project"
  | "nonprofit"
  | "investment"
  | "personal";

export const COMPANY_TYPES: { value: CompanyType; label: string; description: string }[] = [
  { value: "startup", label: "Startup", description: "A new venture built for high growth." },
  { value: "company", label: "Company", description: "An established, steady-state business." },
  { value: "agency", label: "Agency", description: "A service business you run for clients." },
  { value: "client", label: "Client", description: "Someone you do paid work for, not your own venture." },
  { value: "work", label: "Work", description: "Your day job or employer." },
  { value: "side_project", label: "Side Project", description: "Something you're building on the side." },
  { value: "nonprofit", label: "Nonprofit", description: "A nonprofit or foundation." },
  { value: "investment", label: "Investment", description: "A company you've invested in or advise." },
  { value: "personal", label: "Personal", description: "Personal projects and life admin." },
];

export interface CompanyLinks {
  website?: string;
  linkedin?: string;
  twitter?: string;
  instagram?: string;
  facebook?: string;
  tiktok?: string;
  youtube?: string;
  other?: string;
}

export interface Company {
  id: string;
  workspaceId: string;
  name: string;
  legalName?: string;
  industry?: string;
  type: CompanyType;
  status: CompanyStatus;
  stage: CompanyStage;
  currency: string;
  color: string; // hex accent used for badges/charts tied to this company
  logoUrl?: string;
  description?: string;
  founder?: string;
  startedAt?: number;
  links?: CompanyLinks;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number | null;
}

/** A dated journal entry logged against a company - board updates,
 * decisions, reminders. Distinct from Company.notes (a single free-text
 * blurb edited via the company form): this is a list, each entry with its
 * own user-chosen date, newest first. */
export interface CompanyNote {
  id: string;
  workspaceId: string;
  companyId: string;
  date: number;
  text: string;
  authorId: string;
  createdAt: number;
}

export type ProjectStatus =
  | "not_started"
  | "in_progress"
  | "blocked"
  | "in_review"
  | "completed"
  | "cancelled"
  | "on_hold";
export const PROJECT_STATUSES: { value: ProjectStatus; label: string }[] = [
  { value: "not_started", label: "Not Started" },
  { value: "in_progress", label: "In Progress" },
  { value: "blocked", label: "Blocked" },
  { value: "in_review", label: "In Review" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "on_hold", label: "On Hold" },
];

export type Priority = "critical" | "high" | "medium" | "low";

export const PRIORITIES: { value: Priority; label: string }[] = [
  { value: "critical", label: "Critical" },
  { value: "high", label: "High" },
  { value: "medium", label: "Medium" },
  { value: "low", label: "Low" },
];

export interface Project {
  id: string;
  workspaceId: string;
  companyId: string;
  name: string;
  description?: string;
  priority: Priority;
  status: ProjectStatus;
  ownerId?: string; // WorkspaceMember id
  estimatedMinutes?: number;
  // Whether the estimate falls outside office hours - only off-hours time
  // is billable, so the "Estimated" stat only counts it when this is true.
  isOffHours?: boolean;
  startDate?: number | null;
  endDate?: number | null;
  createdAt: number;
  updatedAt: number;
}

export type TaskStatus = "not_started" | "in_progress" | "blocked" | "in_review" | "completed" | "cancelled";

export const TASK_STATUSES: { value: TaskStatus; label: string }[] = [
  { value: "not_started", label: "Not Started" },
  { value: "in_progress", label: "In Progress" },
  { value: "blocked", label: "Blocked" },
  { value: "in_review", label: "In Review" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
];

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export interface Task {
  id: string;
  workspaceId: string;
  companyId: string;
  projectId?: string;
  contactId?: string;
  title: string;
  description?: string;
  status: TaskStatus;
  priority: Priority;
  ownerId?: string;
  estimatedMinutes?: number;
  // Whether the estimated time falls outside office hours - only off-hours
  // time is billable, so this gates estimatedMinutes out of billable-hours
  // totals (see sumTaskEstimatedHours).
  isOffHours?: boolean;
  dueDate?: number | null;
  // The date the work is/was actually done - distinct from dueDate (a
  // deadline) and completedAt (set automatically off the status field).
  // Lets billable time be attributed to the right calendar day.
  workDate?: number | null;
  completedAt?: number | null;
  order: number; // for kanban column ordering
  tags?: string[];
  subtasks?: Subtask[];
  recurrence?: Recurrence;
  createdAt: number;
  updatedAt: number;
}

export interface TimeEntry {
  id: string;
  workspaceId: string;
  companyId: string;
  projectId?: string;
  taskId?: string;
  memberId: string;
  /** What this entry reads as at a glance (task title, project name, company
   * name, or a freeform note) - denormalized at write time so anything that
   * lists entries (topbar, tables) can show it without joining three more
   * collections. */
  subjectLabel?: string;
  startedAt: number;
  endedAt: number | null; // null while a timer is running
  billable: boolean;
  note?: string;
  createdAt: number;
}

/** A day marked as not-working for a "work" (day job) company - keeps
 * clocked hours honest by excluding days off from work-hour totals instead
 * of just leaving a gap that reads as a missed clock-in. One per
 * company+date; see markTimeOff in lib/data/time-off.ts. */
export type TimeOffReason = "vacation" | "sick" | "holiday" | "personal" | "other";

export const TIME_OFF_REASONS: { value: TimeOffReason; label: string }[] = [
  { value: "vacation", label: "Vacation" },
  { value: "sick", label: "Sick" },
  { value: "holiday", label: "Holiday" },
  { value: "personal", label: "Personal" },
  { value: "other", label: "Other" },
];

export interface TimeOffEntry {
  id: string;
  workspaceId: string;
  companyId: string;
  memberId: string;
  /** Midnight (local) of the day marked off - dates, not timestamps, since
   * a day off isn't a duration. */
  date: number;
  reason: TimeOffReason;
  note?: string;
  createdAt: number;
}

// ===================== Finance =====================

/** Follows the usual small-business chart of accounts (and the lines of IRS
 * Schedule C), so exports map onto what an accountant expects. `value` is
 * stored on expenses and budgets: labels may change, values may not. */
export const EXPENSE_CATEGORIES = [
  { value: "software", label: "Software & Subscriptions" },
  { value: "equipment", label: "Equipment & Hardware" },
  { value: "payroll", label: "Payroll & Benefits" },
  { value: "contractors", label: "Contractors & Freelancers" },
  { value: "marketing", label: "Marketing & Advertising" },
  { value: "office", label: "Office Supplies" },
  { value: "rent", label: "Rent & Lease" },
  { value: "utilities", label: "Utilities, Phone & Internet" },
  { value: "food", label: "Food & Meals" },
  { value: "travel", label: "Travel & Accommodation" },
  { value: "vehicle", label: "Vehicle & Fuel" },
  { value: "inventory", label: "Inventory & Materials" },
  { value: "shipping", label: "Shipping & Delivery" },
  { value: "maintenance", label: "Repairs & Maintenance" },
  { value: "legal", label: "Legal & Professional" },
  { value: "insurance", label: "Insurance" },
  { value: "bank_fees", label: "Bank Fees & Interest" },
  { value: "taxes", label: "Taxes & Licences" },
  { value: "training", label: "Training & Education" },
  { value: "events", label: "Events & Entertainment" },
  { value: "other", label: "Other" },
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]["value"];
export const EXPENSE_CATEGORY_VALUES = EXPENSE_CATEGORIES.map((c) => c.value);

// Not Reimbursed -> Reimbursed - every expense you put in on a company's
// behalf is expected to be paid back eventually, so this just tracks
// whether *you've* gotten that money back yet, not a multi-step approval
// workflow. Value stays "pending" (only the label changed) so existing
// data and code that check `status === "pending"` don't need to change.
export type ExpenseStatus = "pending" | "reimbursed";

export const EXPENSE_STATUSES: { value: ExpenseStatus; label: string }[] = [
  { value: "pending", label: "Not Reimbursed" },
  { value: "reimbursed", label: "Reimbursed" },
];

/** Where an expense's money came from: the company's pooled funds (the
 * capital founders invested) or someone's own pocket - only the latter is
 * owed back, so only the latter has a reimbursement status that matters. */
export type ExpenseFunding = "company" | "personal";

export const EXPENSE_FUNDING: { value: ExpenseFunding; label: string; hint: string }[] = [
  { value: "personal", label: "Paid personally", hint: "Someone paid out of pocket - to be reimbursed" },
  { value: "company", label: "Company funds", hint: "Paid from the money invested in the company" },
];

/** A file attached to a finance record (an expense's receipt, an
 * investment's document). */
export interface FinanceAttachment {
  /** R2 object key (see src/lib/files/keys.ts). Missing only when the file
   * was already lost before the move to R2. */
  key?: string;
  name: string;
  size: number;
}

/**
 * Money *you* put in on a company's behalf - this app tracks what you do
 * for a company, not the company's own books (its revenue/client invoicing
 * live in whatever system runs that side of the business). `status` is
 * about whether you're getting this back, not whether a bill got paid.
 */
export interface Expense {
  id: string;
  workspaceId: string;
  companyId: string;
  /** What the expense was for, e.g. "AWS hosting" - the scannable label a
   * list of expenses is read by. Required: unlike `description` (extra
   * detail), an expense with no name at all isn't useful in a list. */
  title: string;
  /** Optional project (of the same company) this expense was for - enforced
   * by expenseProjectValid in firestore.rules. */
  projectId?: string;
  /** Free-text vendor/payee name - typed directly on the expense rather
   * than linked to a Vendor record, so logging an expense never depends on
   * a vendor having been created first. Separate from the Vendor entity
   * (src/lib/data/vendors.ts), which still exists for tracking contact
   * info on who you regularly pay. */
  vendor?: string;
  category: ExpenseCategory;
  amount: number;
  currency: string;
  date: number;
  description?: string;
  status: ExpenseStatus;
  /** Absent on expenses logged before funding sources existed - read via
   * expenseFunding() (src/lib/finance/ledger.ts), which treats them as
   * "personal" (what every expense meant back then). */
  fundedBy?: ExpenseFunding;
  /** Who paid out of pocket (personal expenses only): a WorkspaceMember id,
   * or just a name for someone without an account. Falls back to createdBy. */
  paidById?: string;
  paidByName?: string;
  /** When `status` last became "reimbursed" and who marked it - set by
   * setExpenseStatus/bulkMarkExpensesReimbursed (src/lib/data/expenses.ts),
   * not hand-edited. Absent while status is "pending". */
  reimbursedAt?: number;
  reimbursedBy?: string; // WorkspaceMember id
  /** When set, rolloverRecurringExpenses (src/lib/data/expenses.ts) keeps
   * creating this expense's next occurrence automatically once its period
   * has passed - a subscription/recurring cost (e.g. monthly AWS hosting)
   * instead of a one-off. Reuses BudgetPeriod rather than a parallel type -
   * "repeats every X" means the same thing for an expense as for a budget. */
  recurringInterval?: BudgetPeriod;
  /** Set only on auto-generated occurrences (never on the one you create by
   * hand) - points at the very first expense in this recurring chain, so
   * rollover can find "the latest occurrence" without relying on matching
   * title/amount, which two unrelated expenses could easily share. */
  recurringRootId?: string;
  receipts?: FinanceAttachment[];
  createdBy: string; // WorkspaceMember id
  createdAt: number;
  updatedAt: number;
}

export type BudgetPeriod = "monthly" | "quarterly" | "yearly";

export const BUDGET_PERIODS: { value: BudgetPeriod; label: string }[] = [
  { value: "monthly", label: "Monthly" },
  { value: "quarterly", label: "Quarterly" },
  { value: "yearly", label: "Yearly" },
];

export interface Budget {
  id: string;
  workspaceId: string;
  companyId: string;
  category: ExpenseCategory;
  period: BudgetPeriod;
  periodStart: number;
  allocatedAmount: number;
  currency: string;
  /** When true, rolloverRecurringBudgets (src/lib/data/budgets.ts) keeps
   * creating this budget's next period automatically once the current one
   * ends, instead of it being a one-off allocation. */
  recurring?: boolean;
  note?: string;
  createdAt: number;
  updatedAt: number;
}

export interface Vendor {
  id: string;
  workspaceId: string;
  companyId: string;
  name: string;
  category?: string;
  contactEmail?: string;
  contactPhone?: string;
  website?: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export type InvestmentType =
  | "equity"
  | "safe"
  | "convertible_note"
  | "debt"
  | "real_estate"
  | "stocks"
  | "crypto"
  | "fund"
  | "other";

export const INVESTMENT_TYPES: { value: InvestmentType; label: string }[] = [
  { value: "equity", label: "Equity" },
  { value: "safe", label: "SAFE" },
  { value: "convertible_note", label: "Convertible Note" },
  { value: "debt", label: "Debt" },
  { value: "real_estate", label: "Real Estate" },
  { value: "stocks", label: "Stocks" },
  { value: "crypto", label: "Crypto" },
  { value: "fund", label: "Fund" },
  { value: "other", label: "Other" },
];

export type InvestmentStatus = "active" | "exited" | "written_off";

export const INVESTMENT_STATUSES: { value: InvestmentStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "exited", label: "Exited" },
  { value: "written_off", label: "Written Off" },
];

/** Capital *you* put into a company/asset - a log of what went in and when,
 * not a mark-to-market tracker (no current value/ownership % - this app
 * doesn't follow what the stake is worth now, only what you put in). */
export interface Investment {
  id: string;
  workspaceId: string;
  companyId: string;
  type: InvestmentType;
  status: InvestmentStatus;
  /** What this investment was, e.g. "Series A round in Acme Corp" - the
   * scannable label a list of investments is read by, same role as
   * Expense.title. */
  description: string;
  amount: number;
  currency: string;
  date: number;
  note?: string;
  /** Who put the money in: a WorkspaceMember id (a founder with an
   * account), or just a name for an outside investor. Both absent on
   * investments logged before this existed ("Unassigned"). */
  investorId?: string;
  investorName?: string;
  createdBy?: string; // WorkspaceMember id
  /** Supporting documents - bank transfer confirmations, signed agreements,
   * cap table extracts, anything backing up the record. Broader than
   * Expense's `receipts` (same FinanceAttachment shape, different name
   * since "receipt" undersells what an investment's paperwork usually is). */
  documents?: FinanceAttachment[];
  createdAt: number;
  updatedAt: number;
}

// ===================== CRM =====================

export type ContactStatus = "active" | "inactive";

/** Where this contact/lead came from. Free-text `source` also accepts
 * anything else a user types, this is just the quick-pick list. */
export const CONTACT_SOURCES = ["Website form", "Referral", "Trade show", "Outbound", "Event", "Other"] as const;

export interface Contact {
  id: string;
  workspaceId: string;
  companyId: string;
  name: string;
  title?: string;
  /** The prospect's own employer/company (free text, e.g. "Acme Corp") -
   * distinct from `companyId` above, which is which of *your* companies
   * this contact is tracked under, not who they work for. */
  prospectCompany?: string;
  email?: string;
  phone?: string;
  linkedin?: string;
  /** Lead source, e.g. "Website form", "Referral", "Trade show". */
  source?: string;
  /** WorkspaceMember id - the rep responsible for this relationship. */
  ownerId?: string;
  /** Superseded by the contactActivity thread (see below) - kept only so
   * contacts written before that existed don't lose their note. */
  notes?: string;
  status: ContactStatus;
  lastContactedAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

/** A contact's activity timeline - same shape and purpose as DealActivity
 * (see below): the "notes" thread plus a manually-logged history of calls/
 * emails/meetings, since there's no real inbox/calendar sync to draw from. */
export type ContactActivityType = "note" | "call" | "email" | "meeting" | "created";

export interface ContactActivity {
  id: string;
  workspaceId: string;
  contactId: string;
  type: ContactActivityType;
  text?: string;
  /** When the call/email/meeting/note actually happened, if backdated -
   * distinct from createdAt (when it was logged). Falls back to createdAt
   * for display/sort when absent. */
  date?: number;
  authorId: string;
  createdAt: number;
}

export type DealStage =
  | "prospecting"
  | "qualification"
  | "meeting"
  | "proposal"
  | "negotiation"
  | "closed_won"
  | "closed_lost";

export const DEAL_STAGES: { value: DealStage; label: string; description: string }[] = [
  { value: "prospecting", label: "Prospecting", description: "Identifying target accounts or initial leads." },
  {
    value: "qualification",
    label: "Qualification",
    description: "Confirming the buyer has a real need, budget, and authority.",
  },
  { value: "meeting", label: "Meeting or Demo", description: "Presenting the product or service solution." },
  { value: "proposal", label: "Proposal", description: "Delivering formal pricing, terms, and scope." },
  { value: "negotiation", label: "Negotiation", description: "Adjusting final contract details and terms." },
  { value: "closed_won", label: "Closed Won", description: "Recording the final outcome - won." },
  { value: "closed_lost", label: "Closed Lost", description: "Recording the final outcome - lost." },
];

/** Stages a deal can still be dragged into/out of on the board - the two
 * closed stages are terminal outcomes, not a step in the flow. */

/** Maps this app's older 6-stage pipeline (lead/qualified/proposal/
 * negotiation/won/lost) onto the current 7-stage one, so deals written
 * before this change keep rendering in a sensible column instead of
 * silently vanishing from the board because their `stage` no longer
 * matches any DEAL_STAGES value. Anything already valid passes through. */
const LEGACY_STAGE_MAP: Record<string, DealStage> = {
  lead: "prospecting",
  qualified: "qualification",
  proposal: "proposal",
  negotiation: "negotiation",
  won: "closed_won",
  lost: "closed_lost",
};

export function normalizeDealStage(stage: string): DealStage {
  return (LEGACY_STAGE_MAP[stage] ?? stage) as DealStage;
}

/** Where the lead/deal originated - free-text `source` also accepts
 * anything else a user types, this is just the quick-pick list. */
export const DEAL_SOURCES = ["Inbound", "Referral", "Outbound", "Event", "Partner", "Other"] as const;

export interface Deal {
  id: string;
  workspaceId: string;
  companyId: string;
  contactId?: string;
  title: string;
  value: number;
  currency: string;
  stage: DealStage;
  probability?: number; // 0-100
  expectedCloseDate?: number | null;
  /** WorkspaceMember id - the rep responsible for this deal. */
  ownerId?: string;
  /** Origin channel of the lead, e.g. "Inbound", "Referral". Free text. */
  source?: string;
  /** Action-based rule for what has to happen to move this deal forward. */
  exitCriteria?: string;
  /** The next logged task or scheduled meeting for this deal. */
  nextStep?: string;
  nextStepDate?: number | null;
  /** Superseded by the dealActivity thread (see below) - kept only so
   * deals written before that existed don't lose their note. */
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

/** A single entry in a deal's activity timeline - doubles as the "notes"
 * thread (type "note") and an auto-generated history of what happened and
 * when (type "created"/"stage_change"), plus manually-logged touchpoints
 * ("call"/"email"/"meeting") in lieu of a real inbox/calendar sync. */
export type DealActivityType = "note" | "call" | "email" | "meeting" | "stage_change" | "created";

export interface DealActivity {
  id: string;
  workspaceId: string;
  dealId: string;
  type: DealActivityType;
  text?: string;
  /** When the call/email/meeting/note actually happened, if backdated -
   * distinct from createdAt (when it was logged). Falls back to createdAt
   * for display/sort when absent. */
  date?: number;
  fromStage?: DealStage;
  toStage?: DealStage;
  authorId: string;
  createdAt: number;
}

// ===================== Documents =====================

export interface DocumentFile {
  id: string;
  workspaceId: string;
  companyId?: string;
  contactId?: string;
  dealId?: string;
  name: string;
  description?: string;
  /** R2 object key (see src/lib/files/keys.ts). Missing only when the file
   * was already lost before the move to R2. */
  key?: string;
  contentType: string;
  size: number;
  uploadedBy: string; // WorkspaceMember id
  /** User-chosen document date (defaults to upload date, but editable -
   * e.g. backdating a signed contract). Optional only because documents
   * uploaded before this field existed don't have one; falls back to
   * `createdAt` wherever it's read. */
  date?: number;
  createdAt: number;
}

// ===================== Recurrence =====================
// Shared by calendar events and meetings. There's no background job in this
// app to expand a recurrence rule lazily, so a recurring series is
// materialized as N real documents up front (see src/lib/recurrence.ts) -
// each one denormalizes this so it can say "I'm 3 of 12, weekly" and so
// deleting the whole series can find its siblings via groupId.

export type RecurrenceFrequency = "daily" | "weekly" | "monthly";

export const RECURRENCE_FREQUENCIES: { value: RecurrenceFrequency; label: string }[] = [
  { value: "daily", label: "Daily" },
  { value: "weekly", label: "Weekly" },
  { value: "monthly", label: "Monthly" },
];

export interface Recurrence {
  frequency: RecurrenceFrequency;
  interval: number; // every N days/weeks/months
  groupId: string; // shared across every instance in the series
  index: number; // 0-based position of this instance within the series
  count: number; // total instances generated for the series
}

// ===================== Calendar =====================

export type CalendarEventType = "event" | "deadline" | "reminder";

export interface CalendarEvent {
  id: string;
  workspaceId: string;
  companyId?: string;
  title: string;
  type: CalendarEventType;
  startsAt: number;
  endsAt?: number | null;
  allDay: boolean;
  notes?: string;
  recurrence?: Recurrence;
  createdBy: string;
  createdAt: number;
}

// ===================== Meetings =====================

export type MeetingStatus = "scheduled" | "completed" | "cancelled";


export interface Meeting {
  id: string;
  workspaceId: string;
  companyId: string;
  title: string;
  scheduledAt: number;
  durationMinutes: number;
  attendeeIds: string[]; // WorkspaceMember ids
  location?: string;
  agenda?: string;
  notes?: string;
  status: MeetingStatus;
  recurrence?: Recurrence;
  createdAt: number;
  updatedAt: number;
}

// ===================== Google Calendar sync =====================
// Admin-SDK-only data - never readable from the client Firestore SDK (no
// firestore.rules block exists for either collection, and unmatched paths
// default-deny). See src/lib/google-calendar/ and src/app/api/integrations/
// google-calendar/**.

export type GoogleCalendarConnectionStatus = "connected" | "error";

/** One doc per connected FounderOS user, at googleCalendarConnections/{uid} -
 * each workspace member connects their own Google account. */
export interface GoogleCalendarConnection {
  uid: string;
  workspaceId: string;
  googleEmail: string;
  calendarId: string; // "primary" - the account's main Google Calendar
  taskListId?: string; // the dedicated "FounderOS" Google Tasks list - see src/lib/google-calendar/task-sync.ts
  accessToken: string;
  refreshToken: string;
  expiryDate: number;
  scope: string;
  syncToken?: string; // incremental-sync cursor for calendar.events.list
  channelId?: string; // active watch() channel, if domain verification allows one
  resourceId?: string;
  channelExpiration?: number;
  status: GoogleCalendarConnectionStatus;
  lastError?: string;
  lastSyncedAt?: number;
  connectedAt: number;
  syncLockedUntil?: number | null; // see acquireSyncLock in src/lib/google-calendar/client.ts
}

/** Links one FounderOS item to the Google event it produced in one
 * connected user's calendar - at
 * workspaces/{workspaceId}/googleEventLinks/{uid}_{kind}_{itemId}. A single
 * CalendarEvent/Meeting can fan out to multiple Google events (one per
 * connected member who can see it), so this can't live as a single field on
 * the item itself. */
export interface GoogleCalendarLink {
  id: string;
  uid: string;
  workspaceId: string;
  kind: "event" | "meeting";
  itemId: string;
  googleEventId: string;
  lastPushedGoogleUpdated?: string; // echo-detection: Google's `updated` right after our own push
  contentHash: string;
  updatedAt: number;
}

/** Links one FounderOS Task to the Google Task it produced, at
 * workspaces/{workspaceId}/googleTaskLinks/{uid}_{taskId}. One link per
 * task's owner - unlike GoogleCalendarLink, there's no fan-out to multiple
 * connected users, since a task has a single owner. Two-way for already-
 * linked tasks (see src/lib/google-calendar/task-sync.ts), but a task
 * created directly in Google Tasks never gets a link at all - see that
 * file's module docstring for why. */
export interface GoogleTaskLink {
  id: string;
  uid: string;
  workspaceId: string;
  taskId: string;
  googleTaskId: string;
  lastPushedGoogleUpdated?: string; // echo-detection: Google's `updated` right after our own push
  contentHash: string;
  updatedAt: number;
}

// ===================== Goals =====================

export type GoalStatus = "not_started" | "in_progress" | "completed" | "missed";

export const GOAL_STATUSES: { value: GoalStatus; label: string }[] = [
  { value: "not_started", label: "Not Started" },
  { value: "in_progress", label: "In Progress" },
  { value: "completed", label: "Completed" },
  { value: "missed", label: "Missed" },
];

export type GoalCategory = "revenue" | "growth" | "product" | "personal" | "other";

export const GOAL_CATEGORIES: { value: GoalCategory; label: string }[] = [
  { value: "revenue", label: "Revenue" },
  { value: "growth", label: "Growth" },
  { value: "product", label: "Product" },
  { value: "personal", label: "Personal" },
  { value: "other", label: "Other" },
];

export interface Goal {
  id: string;
  workspaceId: string;
  companyId?: string;
  title: string;
  description?: string;
  category: GoalCategory;
  status: GoalStatus;
  targetValue?: number;
  currentValue?: number;
  unit?: string; // e.g. "$", "customers", "%"
  targetDate?: number | null;
  linkedTaskIds?: string[];
  linkedProjectIds?: string[];
  createdAt: number;
  updatedAt: number;
}

/** One snapshot of a goal's currentValue at a point in time, written
 * alongside every progress update - flat workspace-level collection filtered
 * by goalId, same convention as DealActivity/ContactActivity, not an array
 * appended to the Goal doc. Powers the progress trend chart. */
export interface GoalProgressEntry {
  id: string;
  workspaceId: string;
  goalId: string;
  value: number;
  recordedAt: number;
}

// ===================== Ideas =====================

export type IdeaStatus = "new" | "considering" | "planned" | "in_progress" | "shipped" | "rejected";

export const IDEA_STATUSES: { value: IdeaStatus; label: string }[] = [
  { value: "new", label: "New" },
  { value: "considering", label: "Considering" },
  { value: "planned", label: "Planned" },
  { value: "in_progress", label: "In Progress" },
  { value: "shipped", label: "Shipped" },
  { value: "rejected", label: "Rejected" },
];

export interface Idea {
  id: string;
  workspaceId: string;
  companyId?: string;
  title: string;
  description?: string;
  status: IdeaStatus;
  votes: number;
  tags?: string[];
  impact?: number; // 1-5
  effort?: number; // 1-5
  convertedTo?: { type: "task" | "project"; id: string };
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

// ===================== Learning =====================

export type LearningType = "book" | "course" | "article" | "podcast" | "video" | "other";

export const LEARNING_TYPES: { value: LearningType; label: string }[] = [
  { value: "book", label: "Book" },
  { value: "course", label: "Course" },
  { value: "article", label: "Article" },
  { value: "podcast", label: "Podcast" },
  { value: "video", label: "Video" },
  { value: "other", label: "Other" },
];

export type LearningStatus = "queued" | "in_progress" | "completed";

export const LEARNING_STATUSES: { value: LearningStatus; label: string }[] = [
  { value: "queued", label: "Queued" },
  { value: "in_progress", label: "In Progress" },
  { value: "completed", label: "Completed" },
];

export interface LearningItem {
  id: string;
  workspaceId: string;
  title: string;
  type: LearningType;
  status: LearningStatus;
  url?: string;
  notes?: string;
  rating?: number; // 1-5
  createdAt: number;
  updatedAt: number;
}
