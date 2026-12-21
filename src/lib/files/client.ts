import { auth } from "@/lib/firebase/client";
import { type FileKind, type FileRef, maxUploadBytes } from "./keys";

/** Browser side of file storage: everything goes through /api/files, which
 * checks the caller's workspace role before touching the R2 bucket. */
async function authedFetch<T>(url: string, init: RequestInit): Promise<T> {
  const user = auth.currentUser;
  if (!user) throw new Error("Not signed in");
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${await user.getIdToken()}`);
  const res = await fetch(url, { ...init, headers });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `Request failed (${res.status})`);
  return data as T;
}

const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

async function upload(workspaceId: string, kind: FileKind, file: File) {
  const max = maxUploadBytes(kind);
  if (file.size > max) throw new Error(`"${file.name}" is too large - the limit is ${max / 1024 / 1024} MB`);
  const query = new URLSearchParams({ workspaceId, kind, name: file.name });
  return authedFetch<{ key: string; url?: string }>(`/api/files?${query}`, {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
}

/** Documents, receipts, investment documents. Resolves to the storage key to
 * save on the record. */
export async function uploadFile(
  workspaceId: string,
  kind: "documents" | "receipts" | "investment-documents",
  file: File
): Promise<string> {
  return (await upload(workspaceId, kind, file)).key;
}

/** Logos and avatars. Resolves to a URL usable directly in an <img>. */
export async function uploadPublicImage(workspaceId: string, kind: "logos" | "avatars", file: File): Promise<string> {
  const { url } = await upload(workspaceId, kind, file);
  if (!url) throw new Error("Upload didn't return a URL");
  return url;
}

/** Must run while the record still references the file: that reference is
 * what authorizes the delete. */
export async function deleteFile(ref: FileRef): Promise<void> {
  await authedFetch("/api/files", jsonBody("DELETE", ref));
}

/** Opens a private file in a new tab (or downloads it, for types a browser
 * can't safely display). The tab is opened before the request, since popup
 * blockers only allow it directly inside the click. */
export async function openFile(ref: FileRef): Promise<void> {
  const tab = window.open("", "_blank");
  if (tab) tab.opener = null;
  try {
    const { url } = await authedFetch<{ url: string }>("/api/files/link", jsonBody("POST", ref));
    if (tab) tab.location.href = url;
    else window.location.assign(url);
  } catch (err) {
    tab?.close();
    throw err;
  }
}
