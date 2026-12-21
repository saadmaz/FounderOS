/**
 * The storage layout, shared by client and server. Every object lives at
 * `workspaces/{workspaceId}/{kind}/{uuid}.{ext}`, so the key alone says which
 * workspace owns it and which access rules apply. The random id is never
 * derived from user input, so keys can't collide or be guessed.
 */
export const FILE_KINDS = ["documents", "receipts", "investment-documents", "logos", "avatars"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

/** Shown inside <img> tags, which can't send an auth header: served by
 * their unguessable key. Everything else needs a signed link. */
const PUBLIC_KINDS: readonly FileKind[] = ["logos", "avatars"];
export const isPublicKind = (kind: FileKind) => PUBLIC_KINDS.includes(kind);

const MB = 1024 * 1024;
/** Uploads are buffered in the Worker (128 MB of memory), so keep well clear. */
export const maxUploadBytes = (kind: FileKind) => (isPublicKind(kind) ? 5 * MB : 25 * MB);

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/avif", "image/svg+xml"];
export const isAllowedContentType = (kind: FileKind, contentType: string) =>
  !isPublicKind(kind) || IMAGE_TYPES.includes(contentType);

/** Types a browser can show in a tab without being able to run script on our
 * origin. HTML and SVG are deliberately absent: those download instead. */
const INLINE_TYPES = [
  "application/pdf",
  "text/plain",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
];
export const canDisplayInline = (contentType: string) => INLINE_TYPES.includes(contentType);

/** Drops parameters ("text/plain; charset=utf-8") and anything malformed. */
export function normalizeContentType(value: string | null | undefined): string {
  const type = (value ?? "").split(";")[0].trim().toLowerCase();
  return /^[\w.+-]+\/[\w.+-]+$/.test(type) ? type : "application/octet-stream";
}

export function buildFileKey(workspaceId: string, kind: FileKind, fileName: string): string {
  const ext = fileName.match(/\.([A-Za-z0-9]{1,10})$/)?.[1]?.toLowerCase();
  return `workspaces/${workspaceId}/${kind}/${crypto.randomUUID()}${ext ? `.${ext}` : ""}`;
}

const KEY_PATTERN = /^workspaces\/([A-Za-z0-9_-]+)\/([a-z-]+)\/[A-Za-z0-9-]+(?:\.[a-z0-9]{1,10})?$/;

/** Null for anything that isn't exactly a key this app could have made. */
export function parseFileKey(key: string): { workspaceId: string; kind: FileKind } | null {
  const match = KEY_PATTERN.exec(key);
  if (!match || !isFileKind(match[2])) return null;
  return { workspaceId: match[1], kind: match[2] };
}

export function isFileKind(value: unknown): value is FileKind {
  return (FILE_KINDS as readonly unknown[]).includes(value);
}

export const publicFilePath = (key: string) => `/api/files/public/${key}`;

/** Which Firestore collection's records may reference each private kind. */
export const RECORD_KINDS = {
  documents: "documents",
  expenses: "receipts",
  investments: "investment-documents",
} as const satisfies Record<string, FileKind>;
export type FileRecordCollection = keyof typeof RECORD_KINDS;

/** A private file as reached through the record it's attached to - access to
 * the file is always decided by access to that record. */
export interface FileRef {
  collection: FileRecordCollection;
  recordId: string;
  key: string;
}
