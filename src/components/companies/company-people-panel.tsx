"use client";

import { Mail, Trash2, UserPlus, Users } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { EmptyState } from "@/components/shared/empty-state";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth/auth-provider";
import { sendInviteEmail } from "@/lib/auth/actions";
import { useConfirm } from "@/lib/confirm/confirm-provider";
import { createInvite, revokeInvite, useInvites } from "@/lib/data/invites";
import { removeCompanyAccess, useMembers } from "@/lib/data/members";
import { formatDate } from "@/lib/format";
import { roleLabel, type Company, type WorkspaceMember } from "@/lib/types";
import { useWorkspace } from "@/lib/workspace/workspace-provider";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * People tab on a company: who can work on this company. Co-founders added
 * here get access to this company only (documents, finance, tasks, CRM...),
 * not the rest of the workspace. Owners/admins can add and remove people;
 * everyone else sees the list read-only.
 */
export function CompanyPeoplePanel({ company }: { company: Company }) {
  const { workspace, role } = useWorkspace();
  const { user } = useAuth();
  const confirm = useConfirm();
  const canManagePeople = role === "owner" || role === "admin";
  const { data: members, loading } = useMembers(workspace?.id ?? null);
  // Listing invites is owner/admin only in firestore.rules.
  const { data: invites } = useInvites(canManagePeople ? (workspace?.id ?? null) : null);
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);

  const fullAccess = members.filter((m) => m.role !== "cofounder");
  const cofounders = members.filter((m) => m.role === "cofounder" && m.companyIds?.includes(company.id));
  const pending = invites.filter((i) => i.companyId === company.id);

  async function handleAdd() {
    if (!workspace || !user) return;
    const address = email.trim().toLowerCase();
    if (!EMAIL_RE.test(address)) {
      toast.error("Enter a valid email address.");
      return;
    }
    if (fullAccess.some((m) => m.email.toLowerCase() === address)) {
      toast.error(`${address} already has access to every company in this workspace.`);
      return;
    }
    if (cofounders.some((m) => m.email.toLowerCase() === address) || pending.some((i) => i.email === address)) {
      toast.error(`${address} is already added to ${company.name}.`);
      return;
    }
    setSending(true);
    try {
      const inviteId = await createInvite(
        workspace,
        { email: address, role: "cofounder", company: { id: company.id, name: company.name } },
        { uid: user.uid, displayName: user.displayName ?? user.email ?? "A teammate" }
      );
      try {
        await sendInviteEmail(inviteId);
        toast.success(`Invite sent to ${address}`);
      } catch {
        toast.warning(
          `Invite created, but the email didn't send. Share this link: ${window.location.origin}/invite/${inviteId}`,
          { duration: 20_000 }
        );
      }
      setEmail("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Couldn't add that person. Try again.");
    } finally {
      setSending(false);
    }
  }

  async function handleRemove(member: WorkspaceMember) {
    if (!workspace) return;
    const ok = await confirm(
      `Remove ${member.displayName} from ${company.name}? They'll lose access to its documents, finance and everything else.`
    );
    if (!ok) return;
    try {
      await removeCompanyAccess(workspace.id, member, company.id);
      toast.success(`${member.displayName} removed from ${company.name}`);
    } catch {
      toast.error("Couldn't remove them. Try again.");
    }
  }

  async function handleRevoke(inviteId: string, address: string) {
    if (!(await confirm(`Cancel the invite to ${address}?`))) return;
    try {
      await revokeInvite(inviteId);
    } catch {
      toast.error("Couldn't cancel the invite.");
    }
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-6 p-4 lg:p-6">
      {canManagePeople && (
        <div className="space-y-2 rounded-xl border border-border bg-surface/50 p-3">
          <p className="text-sm font-medium">Add a co-founder or partner</p>
          <p className="text-xs text-muted-foreground">
            They&apos;ll get an email invite, then can upload documents, log expenses and reimbursements, and work on
            everything in {company.name} - without seeing your other companies.
          </p>
          <form
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              handleAdd();
            }}
          >
            <Input
              type="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="sm:max-w-xs"
            />
            <Button type="submit" size="sm" className="gap-1.5" disabled={sending || !email.trim()}>
              <UserPlus className="size-3.5" />
              {sending ? "Sending…" : "Send invite"}
            </Button>
          </form>
        </div>
      )}

      <section className="space-y-2">
        <h3 className="text-sm font-medium">Co-founders</h3>
        {loading ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : cofounders.length === 0 && pending.length === 0 ? (
          <EmptyState
            icon={Users}
            title="No one added yet"
            description={
              canManagePeople
                ? `Invite a co-founder by email to give them access to ${company.name}.`
                : `No co-founders have been added to ${company.name}.`
            }
          />
        ) : (
          <div className="space-y-2">
            {cofounders.map((m) => (
              <PersonRow key={m.id} member={m}>
                {canManagePeople && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-7 shrink-0"
                    aria-label={`Remove ${m.displayName}`}
                    onClick={() => handleRemove(m)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
              </PersonRow>
            ))}
            {pending.map((inv) => (
              <div key={inv.id} className="flex items-center gap-3 rounded-lg border border-dashed border-border p-3">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
                  <Mail className="size-3.5 text-muted-foreground" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{inv.email}</p>
                  <p className="text-xs text-muted-foreground">Invite pending · expires {formatDate(inv.expiresAt)}</p>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => handleRevoke(inv.id, inv.email)}>
                  Cancel
                </Button>
              </div>
            ))}
          </div>
        )}
      </section>

      {role !== "cofounder" && fullAccess.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Workspace members</h3>
          <p className="text-xs text-muted-foreground">These people have access to every company in the workspace.</p>
          <div className="space-y-2">
            {fullAccess.map((m) => (
              <PersonRow key={m.id} member={m} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function PersonRow({ member, children }: { member: WorkspaceMember; children?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border p-3">
      <Avatar className="size-8">
        <AvatarImage src={member.photoURL} />
        <AvatarFallback className="text-xs">{(member.displayName || member.email)[0]?.toUpperCase()}</AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{member.displayName}</p>
        <p className="truncate text-xs text-muted-foreground">
          {member.email} · {roleLabel(member.role)}
        </p>
      </div>
      {children}
    </div>
  );
}
