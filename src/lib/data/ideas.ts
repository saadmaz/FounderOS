"use client";

import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  increment,
  orderBy,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase/client";
import type { Idea, IdeaStatus } from "@/lib/types";
import { now } from "./firestore-helpers";
import { companyConstraints, scopeKey, useCompanyScope } from "./company-scope";
import { useCollection } from "./use-collection";

const path = (workspaceId: string) => `workspaces/${workspaceId}/ideas`;

export function useIdeas(workspaceId: string | null, companyId?: string) {
  const scope = useCompanyScope();
  const filter = companyConstraints(scope, companyId);
  const constraints = [...(filter ?? []), orderBy("createdAt", "desc")];
  return useCollection<Idea>(workspaceId && filter ? path(workspaceId) : null, constraints, [
    workspaceId,
    companyId,
    scopeKey(scope),
  ]);
}

export async function createIdea(
  workspaceId: string,
  input: Pick<Idea, "title" | "createdBy"> & Partial<Idea>
) {
  const ts = now();
  return addDoc(collection(db, path(workspaceId)), {
    status: "new" as IdeaStatus,
    votes: 0,
    ...input,
    workspaceId,
    createdAt: ts,
    updatedAt: ts,
  });
}

export async function updateIdea(workspaceId: string, ideaId: string, patch: Partial<Idea>) {
  return updateDoc(doc(db, path(workspaceId), ideaId), {
    ...patch,
    updatedAt: now(),
  });
}

export async function setIdeaStatus(workspaceId: string, ideaId: string, status: IdeaStatus) {
  return updateIdea(workspaceId, ideaId, { status });
}

export async function upvoteIdea(workspaceId: string, ideaId: string) {
  return updateDoc(doc(db, path(workspaceId), ideaId), {
    votes: increment(1),
    updatedAt: now(),
  });
}

export async function deleteIdea(workspaceId: string, ideaId: string) {
  return deleteDoc(doc(db, path(workspaceId), ideaId));
}

/** impact - effort: higher is better (high impact, low effort). Undefined
 * when either isn't set, so the "priority" sort mode can push those last
 * instead of treating a missing score as zero (which would misleadingly
 * outrank a deliberately low-impact/high-effort idea). */
export function priorityScore(idea: Pick<Idea, "impact" | "effort">): number | undefined {
  if (typeof idea.impact !== "number" || typeof idea.effort !== "number") return undefined;
  return idea.impact - idea.effort;
}
