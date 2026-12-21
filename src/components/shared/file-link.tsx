"use client";

import type { ComponentProps } from "react";
import { toast } from "sonner";
import { openFile } from "@/lib/files/client";
import type { FileRecordCollection } from "@/lib/files/keys";

export interface FileLinkTarget {
  collection: FileRecordCollection;
  recordId: string;
  /** Undefined when the stored file no longer exists. */
  fileKey: string | undefined;
}

export function openFileWithToast({ collection, recordId, fileKey }: FileLinkTarget) {
  if (!fileKey) {
    toast.error("This file is no longer available. Upload it again to replace it.");
    return;
  }
  openFile({ collection, recordId, key: fileKey }).catch((err) =>
    toast.error(err instanceof Error ? err.message : "Couldn't open the file. Try again.")
  );
}

/** Opens a private stored file. A button rather than an <a href>, because
 * the link is short-lived and only issued on click. */
export function FileLink({
  collection,
  recordId,
  fileKey,
  ...props
}: FileLinkTarget & Omit<ComponentProps<"button">, "type" | "onClick">) {
  return <button {...props} type="button" onClick={() => openFileWithToast({ collection, recordId, fileKey })} />;
}
