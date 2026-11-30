"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth/auth-provider";
import { ensureWorkspaceForUser, getMember, getWorkspace } from "@/lib/data/workspace";
import { useUIStore } from "@/lib/store/ui-store";
import type { Role, Workspace } from "@/lib/types";

interface WorkspaceContextValue {
  workspace: Workspace | null;
  role: Role | null;
  /** Companies a co-founder is limited to; null for full workspace members. */
  companyScope: string[] | null;
  loading: boolean;
}

const WorkspaceContext = createContext<WorkspaceContextValue>({
  workspace: null,
  role: null,
  companyScope: null,
  loading: true,
});

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const { user, loading: authLoading } = useAuth();
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [companyScope, setCompanyScope] = useState<string[] | null>(null);
  const [loading, setLoading] = useState(true);
  const bootstrapLocked = useUIStore((s) => s.workspaceBootstrapLocked);

  useEffect(() => {
    if (authLoading || !user) return;
    // Held by the invite-acceptance page while it signs up/accepts on this
    // user's behalf - see the lock's own doc comment in ui-store.ts. Stay in
    // `loading` rather than bootstrapping a workspace out from under it; this
    // effect re-runs the moment the lock releases (it's a dependency below).
    if (bootstrapLocked) return;
    let cancelled = false;
    // Reset to loading when the user changes (e.g. re-auth) - initial
    // mount is already `true` from useState's default above.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true);
    (async () => {
      try {
        const workspaceId = await ensureWorkspaceForUser(user);
        const [ws, member] = await Promise.all([
          getWorkspace(workspaceId),
          getMember(workspaceId, user.uid),
        ]);
        if (cancelled) return;
        setWorkspace(ws);
        setRole(member?.role ?? null);
        setCompanyScope(member?.role === "cofounder" ? (member.companyIds ?? []) : null);
      } catch (err) {
        console.error("Failed to load workspace", err);
        if (!cancelled) {
          setWorkspace(null);
          setRole(null);
          setCompanyScope(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, authLoading, bootstrapLocked]);

  // No signed-in user: nothing to load, and any previously loaded
  // workspace from a prior session no longer applies.
  const value =
    !authLoading && !user
      ? { workspace: null, role: null, companyScope: null, loading: false }
      : { workspace, role, companyScope, loading: authLoading || loading };

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  return useContext(WorkspaceContext);
}
