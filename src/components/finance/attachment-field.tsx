"use client";

import { FileText, Paperclip, Upload, X } from "lucide-react";
import { useRef } from "react";
import { FileLink } from "@/components/shared/file-link";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { attachmentId } from "@/lib/data/attachments";
import type { FinanceAttachment } from "@/lib/types";

/**
 * Multi-file picker for the documents attached to a finance record (an
 * Expense's receipts, an Investment's supporting documents) - handles two
 * lists (already-saved attachments, new files staged for upload), either
 * of which can hold any number of files, not just one.
 */
export function AttachmentField({
  label,
  collection,
  recordId,
  existing,
  onRemoveExisting,
  files,
  onFilesChange,
}: {
  label: string;
  collection: "expenses" | "investments";
  /** Unset while creating a record, when there are no existing files yet. */
  recordId: string | undefined;
  existing: FinanceAttachment[];
  onRemoveExisting: (attachment: FinanceAttachment) => void;
  files: File[];
  onFilesChange: (files: File[]) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  function addFiles(selected: FileList | null) {
    if (!selected || selected.length === 0) return;
    onFilesChange([...files, ...Array.from(selected)]);
  }

  function removeStagedFile(index: number) {
    onFilesChange(files.filter((_, i) => i !== index));
  }

  const hasAny = existing.length > 0 || files.length > 0;

  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>

      {hasAny && (
        <div className="space-y-1.5">
          {existing.map((att) => (
            <div
              key={attachmentId(att)}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
            >
              <FileLink
                collection={collection}
                recordId={recordId ?? ""}
                fileKey={att.key}
                className="flex min-w-0 items-center gap-2 text-sm hover:underline"
              >
                <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{att.name}</span>
              </FileLink>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6 shrink-0 text-muted-foreground-2 hover:text-danger"
                onClick={() => onRemoveExisting(att)}
                aria-label={`Remove ${att.name}`}
              >
                <X className="size-3.5" />
              </Button>
            </div>
          ))}
          {files.map((file, i) => (
            <div
              key={`${file.name}-${i}`}
              className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface px-3 py-2"
            >
              <span className="flex min-w-0 items-center gap-2 text-sm">
                <Paperclip className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{file.name}</span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-6 shrink-0"
                onClick={() => removeStagedFile(i)}
                aria-label={`Remove ${file.name}`}
              >
                <X className="size-3.5" />
              </Button>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-border bg-surface px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:border-border-hover"
      >
        <Upload className="size-3.5" />
        {hasAny ? "Attach more files" : "Attach files"}
      </button>

      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          addFiles(e.target.files);
          // Reset so picking the same file again after removing it still fires onChange.
          e.target.value = "";
        }}
      />
    </div>
  );
}
