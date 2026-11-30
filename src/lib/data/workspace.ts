"use client";

import type { User } from "firebase/auth";
import { collection, doc, getDoc, setDoc, writeBatch } from "firebase/firestore";
import { trackEvent } from "@/lib/analytics";
import { db } from "@/lib/firebase/client";
import type { Workspace, WorkspaceMember } from "@/lib/types";
import { now, omitUndefined } from "./firestore-helpers";

/**
 * Every user needs exactly one workspace to land in. This finds their
 * existing one via the userWorkspaces pointer doc, or bootstraps a brand
 * new workspace + owner membership on first sign-in.
 */
export async function ensureWorkspaceForUser(user: User): Promise<string> {
  const pointerRef = doc(db, "userWorkspaces", user.uid);
  const pointerSnap = await getDoc(pointerRef);
  if (pointerSnap.exists()) {
    return pointerSnap.data().primaryWorkspaceId as string;
  }

  const workspaceRef = doc(collection(db, "workspaces"));
  const memberRef = doc(db, "workspaces", workspaceRef.id, "members", user.uid);
  const ts = now();

  const name = user.displayName ? `${user.displayName.split(" ")[0]}'s Workspace` : "My Workspace";
  const workspace: Omit<Workspace, "id"> = {
    name,
    slug: workspaceRef.id,
    createdAt: ts,
    createdBy: user.uid,
  };
  const member: Omit<WorkspaceMember, "id"> = omitUndefined({
    workspaceId: workspaceRef.id,
    email: user.email ?? "",
    displayName: user.displayName ?? user.email ?? "Founder",
    photoURL: user.photoURL ?? undefined,
    role: "owner",
    createdAt: ts,
  });

  // The member doc's create rule verifies ownership via get() on the
  // workspace doc, and Firestore rules evaluate get() against the snapshot
  // from *before* the current commit - a single atomic batch could never
  // see this workspace's own doc, so the workspace must land first.
  await setDoc(workspaceRef, workspace);

  const batch = writeBatch(db);
  batch.set(memberRef, member);
  batch.set(pointerRef, { primaryWorkspaceId: workspaceRef.id, workspaceIds: [workspaceRef.id] });
  await batch.commit();

  trackEvent("workspace_created", { workspace_id: workspaceRef.id });
  return workspaceRef.id;
}

export async function getWorkspace(workspaceId: string): Promise<Workspace | null> {
  const snap = await getDoc(doc(db, "workspaces", workspaceId));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as Workspace) : null;
}

export async function getMember(
  workspaceId: string,
  uid: string
): Promise<WorkspaceMember | null> {
  const snap = await getDoc(doc(db, "workspaces", workspaceId, "members", uid));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as WorkspaceMember) : null;
}

/** Every workspace the user belongs to (their own plus any they joined by
 * invite). Pointer docs written before multi-workspace support only have
 * primaryWorkspaceId, which is then the whole list. */
export async function listUserWorkspaces(uid: string): Promise<Workspace[]> {
  const snap = await getDoc(doc(db, "userWorkspaces", uid));
  if (!snap.exists()) return [];
  const data = snap.data() as { primaryWorkspaceId?: string; workspaceIds?: string[] };
  const ids = data.workspaceIds ?? (data.primaryWorkspaceId ? [data.primaryWorkspaceId] : []);
  const workspaces = await Promise.all(ids.map((id) => getWorkspace(id).catch(() => null)));
  return workspaces.filter((w): w is Workspace => w !== null);
}

/** Makes `workspaceId` the one the app opens into. */
export async function switchWorkspace(uid: string, workspaceId: string): Promise<void> {
  await setDoc(doc(db, "userWorkspaces", uid), { primaryWorkspaceId: workspaceId }, { merge: true });
}
