"use client";

import type { FunctionReturnType } from "convex/server";
import { Check, FileText } from "lucide-react";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Badge } from "@/components/ui/badge";
import { DocumentStatusBadge } from "@/components/shared/status-badge";
import { FileDropzone } from "@/components/shared/file-dropzone";
import { useDocumentUpload } from "@/hooks/use-document-upload";
import { formatBytes } from "@/lib/constants/documents";
import { cn } from "@/lib/utils";

export type DocumentsChecklistData = FunctionReturnType<
  typeof api.documents.listByApplication
>;

type ChecklistItem = DocumentsChecklistData["checklist"][number];

/** A mandatory slot that still needs a file (a rejected file does not count). */
export function isMissingMandatory(item: ChecklistItem): boolean {
  return (
    item.isMandatory && (!item.document || item.document.status === "rejected")
  );
}

/**
 * The per-requirement upload list: one slot per document the visa service
 * asks for, with the current file's review status and a dropzone to upload or
 * replace it. Used from the booking page's "Next steps" card, after submission.
 */
export function DocumentsChecklist({
  applicationId,
  checklist,
  canUpload,
}: {
  applicationId: Id<"applications">;
  checklist: DocumentsChecklistData;
  canUpload: boolean;
}) {
  const uploader = useDocumentUpload({ applicationId });

  if (checklist.checklist.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-border bg-surface px-4 py-6 text-center text-sm text-muted-foreground">
        This visa service has no document checklist. If our team needs anything,
        it will appear on this page.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {checklist.checklist.map((item) => {
        const slot = `${item.documentKey}:${item.applicantId ?? "general"}`;
        return (
          <div
            key={slot}
            className={cn(
              "rounded-xl border bg-card p-4 transition-colors",
              item.document ? "border-success/30" : "border-border",
            )}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 gap-3">
                <span
                  className={cn(
                    "mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg",
                    item.document
                      ? "bg-success-soft text-success"
                      : "bg-surface text-muted-foreground",
                  )}
                >
                  {item.document ? (
                    <Check className="size-4" aria-hidden />
                  ) : (
                    <FileText className="size-4" aria-hidden />
                  )}
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {item.label}
                    {item.isMandatory && (
                      <span className="ml-1 text-destructive" aria-label="required">
                        *
                      </span>
                    )}
                  </p>
                  {item.applicantName && (
                    <p className="text-xs text-muted-foreground">
                      For {item.applicantName}
                    </p>
                  )}
                  {item.description && (
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {item.description}
                    </p>
                  )}
                </div>
              </div>
              {item.document ? (
                <DocumentStatusBadge status={item.document.status} />
              ) : (
                <Badge variant="outline" className="font-normal text-muted-foreground">
                  Not uploaded
                </Badge>
              )}
            </div>

            {item.document && (
              <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-surface px-3 py-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {item.document.fileName}
                </span>
                <span aria-hidden>·</span>
                <span>{formatBytes(item.document.size)}</span>
                {item.document.reviewNote && (
                  <>
                    <span aria-hidden>·</span>
                    <span>{item.document.reviewNote}</span>
                  </>
                )}
              </p>
            )}

            {canUpload && (
              <FileDropzone
                className="mt-3"
                compact
                uploads={uploader.uploads.filter((upload) =>
                  upload.id.startsWith(`${slot}:`),
                )}
                onRemove={uploader.removeUpload}
                disabled={uploader.isUploading}
                allowedMimeTypes={item.allowedMimeTypes}
                maxSizeBytes={item.maxSizeBytes}
                label={
                  item.document ? `Replace ${item.label}` : `Upload ${item.label}`
                }
                onFiles={(files) => {
                  const file = files[0];
                  if (!file) return;
                  void uploader.upload(file, {
                    documentKey: item.documentKey,
                    label: item.label,
                    applicantId: item.applicantId,
                    constraints: {
                      allowedMimeTypes: item.allowedMimeTypes,
                      maxSizeBytes: item.maxSizeBytes,
                    },
                  });
                }}
              />
            )}
          </div>
        );
      })}

      {!canUpload && (
        <p className="rounded-xl border border-warning/30 bg-warning-soft px-4 py-3 text-sm text-foreground">
          This booking is no longer accepting uploads. Contact the VisaDrive team
          if you need to send a document.
        </p>
      )}
    </div>
  );
}
