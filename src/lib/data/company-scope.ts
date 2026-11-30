"use client";

import { type QueryConstraint, where } from "firebase/firestore";
import { useWorkspace } from "@/lib/workspace/workspace-provider";

/** The companies the signed-in member is limited to (co-founders), or null
 * for full workspace members who see everything. */
export function useCompanyScope(): string[] | null {
  return useWorkspace().companyScope;
}

/** Stable dependency key for useCollection re-subscription. */
export function scopeKey(scope: string[] | null): string {
  return scope ? scope.join(",") : "*";
}

/**
 * The companyId filter a list query needs. Firestore rules aren't filters:
 * a co-founder's query must itself be limited to their companies or the
 * whole query is denied, so every company-bearing list goes through here.
 * Returns null when the query can't return anything (a co-founder with no
 * companies, or asking for a company outside their scope) - callers skip
 * the subscription entirely in that case.
 */
export function companyConstraints(scope: string[] | null, companyId?: string | null): QueryConstraint[] | null {
  if (companyId) {
    if (scope && !scope.includes(companyId)) return null;
    return [where("companyId", "==", companyId)];
  }
  if (!scope) return [];
  if (scope.length === 0) return null;
  // Firestore caps `in` at 30 values - far beyond any realistic co-founder.
  return [where("companyId", "in", scope.slice(0, 30))];
}
