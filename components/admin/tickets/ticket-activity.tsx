"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { Loader2, StickyNote } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { friendlyError } from "@/lib/helpers/error-messages";
import { formatDateTime } from "@/lib/helpers/format";
import { cn } from "@/lib/utils";

import type { TicketDetail } from "./types";

const MAX_NOTE = 2000;

/** Internal note composer. Notes are staff-only and are never sent to the customer. */
export function TicketNoteComposer({
  ticketId,
  canManage,
}: {
  ticketId: TicketDetail["ticket"]["_id"];
  canManage: boolean;
}) {
  const addNote = useMutation(api.supportTickets.addInternalNote);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const trimmed = draft.trim();
  const canSave = canManage && trimmed.length > 0 && draft.length <= MAX_NOTE && !saving;

  async function handleSave() {
    if (!canSave) return;
    setSaving(true);
    try {
      await addNote({ ticketId, body: trimmed });
      setDraft("");
      toast.success("Internal note added.");
    } catch (error) {
      toast.error(friendlyError(error, "Could not add the note."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b border-border px-4 py-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <StickyNote className="size-4" aria-hidden />
          Internal note
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 p-4">
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value.slice(0, MAX_NOTE + 1))}
          rows={3}
          disabled={!canManage}
          placeholder="Only staff can see this. It is never sent to the customer."
          aria-label="Internal note"
          className="resize-y text-sm"
        />
        <div className="flex items-center justify-between gap-3">
          <span
            className={cn(
              "text-[11px] tabular-nums text-muted-foreground",
              draft.length > MAX_NOTE && "text-destructive",
            )}
          >
            {draft.length} / {MAX_NOTE}
          </span>
          <Button size="sm" variant="outline" onClick={() => void handleSave()} disabled={!canSave}>
            {saving && <Loader2 className="size-3.5 animate-spin" aria-hidden />}
            Add note
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** Activity timeline: every status change, assignment, reply and note, newest first. */
export function TicketTimeline({ events }: { events: TicketDetail["events"] }) {
  const ordered = [...events].reverse();
  return (
    <Card className="gap-0 py-0">
      <CardHeader className="border-b border-border px-4 py-3">
        <CardTitle className="text-sm">Activity</CardTitle>
      </CardHeader>
      <CardContent className="p-4">
        {ordered.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing has happened on this ticket yet.</p>
        ) : (
          <ol className="space-y-4">
            {ordered.map((event) => (
              <li key={event._id} className="flex gap-3">
                <span
                  className={cn(
                    "mt-1.5 size-2 shrink-0 rounded-full",
                    event.kind === "note" ? "bg-warning" : "bg-border",
                  )}
                  aria-hidden
                />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                    <span className="font-medium text-foreground">{event.actorName}</span>
                    <span>{formatDateTime(event.createdAt)}</span>
                    {event.kind === "note" && (
                      <span className="rounded-full border border-warning/30 bg-warning-soft px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-warning">
                        Internal note
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-foreground">
                    {event.summary}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
