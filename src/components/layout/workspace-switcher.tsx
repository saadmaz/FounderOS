"use client";

import { Check, ChevronsUpDown } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/lib/auth/auth-provider";
import { listUserWorkspaces, switchWorkspace } from "@/lib/data/workspace";
import type { Workspace } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useWorkspace } from "@/lib/workspace/workspace-provider";

/**
 * Lets someone who belongs to more than one workspace (e.g. their own, plus
 * a company they were added to as a co-founder) move between them. Renders
 * nothing for the usual single-workspace user.
 */
export function WorkspaceSwitcher({ className }: { className?: string }) {
  const { user } = useAuth();
  const { workspace } = useWorkspace();
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    listUserWorkspaces(user.uid)
      .then((list) => {
        if (!cancelled) setWorkspaces(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user, workspace?.id]);

  if (!user || !workspace || workspaces.length < 2) return null;

  async function handleSwitch(id: string) {
    if (!user || id === workspace?.id) return;
    try {
      await switchWorkspace(user.uid, id);
      // Every live subscription is keyed to the current workspace - a full
      // reload is the simplest way to drop them all and start clean.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- intentional full reload
      window.location.assign("/dashboard");
    } catch {
      toast.error("Couldn't switch workspace. Try again.");
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(
          "flex w-full items-center gap-2 rounded-lg border border-sidebar-border px-2.5 py-1.5 text-left text-sm font-medium transition-colors hover:bg-sidebar-accent/60",
          className
        )}
      >
        <span className="flex-1 truncate">{workspace.name}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {workspaces.map((w) => (
          <DropdownMenuItem key={w.id} onClick={() => handleSwitch(w.id)}>
            <span className="flex-1 truncate">{w.name}</span>
            {w.id === workspace.id && <Check className="size-3.5 text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
