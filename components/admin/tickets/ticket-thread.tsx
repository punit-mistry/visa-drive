"use client";

import { useEffect, useRef, useState } from "react";
import { useMutation } from "convex/react";
import { AlertCircle, Loader2, MessageCircle, Send } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/shared/states";
import { MessageBubble } from "@/components/admin/whatsapp/thread-panel";
import { convexErrorData, friendlyError } from "@/lib/helpers/error-messages";
import { cn } from "@/lib/utils";

import type { TicketDetail } from "./types";

const MAX_LENGTH = 4096;

/**
 * The WhatsApp conversation behind a ticket, and the reply composer.
 *
 * The server decides whether a reply may go (opted out, demo allow-list,
 * 24-hour window). `detail.replyBlocked` carries that decision so the composer
 * starts disabled with the reason; a refusal that arrives anyway (the window
 * closed while the page was open) is shown the same way.
 *
 * Production note: outside the 24-hour window Meta only allows approved
 * message templates, and none are wired yet, so those replies cannot be sent.
 */
export function TicketThread({
  detail,
  canManage,
}: {
  detail: TicketDetail;
  canManage: boolean;
}) {
  const reply = useMutation(api.supportTickets.replyViaWhatsApp);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const messageCount = detail.messages.length;
  useEffect(() => {
    const element = scrollRef.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [messageCount]);

  const noConversation = detail.conversation === null;
  const blockedReason = refusal ?? detail.replyBlocked?.message ?? null;
  const trimmed = draft.trim();
  const tooLong = draft.length > MAX_LENGTH;
  const disabled = !canManage || noConversation || blockedReason !== null;
  const canSend = !disabled && trimmed.length > 0 && !tooLong && !sending;

  async function handleSend() {
    if (!canSend) return;
    setSending(true);
    try {
      await reply({ ticketId: detail.ticket._id, body: trimmed });
      setDraft("");
      setRefusal(null);
      toast.success("Reply queued for delivery.");
    } catch (error) {
      const data = convexErrorData(error);
      const code = typeof data?.code === "string" ? data.code : "";
      const message = friendlyError(error, "Could not send the reply.");
      if (["OPTED_OUT", "DEMO_RECIPIENT_BLOCKED", "WINDOW_CLOSED", "NO_CONVERSATION"].includes(code)) {
        setRefusal(message);
      }
      toast.error(message);
    } finally {
      setSending(false);
    }
  }

  return (
    <Card className="gap-0 overflow-hidden py-0">
      <CardHeader className="border-b border-border px-4 py-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <MessageCircle className="size-4" aria-hidden />
          WhatsApp conversation
        </CardTitle>
      </CardHeader>

      <CardContent className="p-0">
        {noConversation ? (
          <EmptyState
            compact
            icon={MessageCircle}
            title="No WhatsApp conversation"
            description="This ticket was logged by hand and is not linked to a WhatsApp chat, so there is nothing to reply to here."
            className="border-0"
          />
        ) : detail.messages.length === 0 ? (
          <EmptyState
            compact
            icon={MessageCircle}
            title="No messages yet"
            description="The conversation has no messages in it."
            className="border-0"
          />
        ) : (
          <div
            ref={scrollRef}
            className="max-h-[52vh] min-h-[16rem] space-y-3 overflow-y-auto scrollbar-thin p-4"
          >
            {detail.messages.map((message) => (
              <MessageBubble key={message._id} message={message} />
            ))}
          </div>
        )}

        <div className="space-y-2 border-t border-border p-3">
          {blockedReason && !noConversation && (
            <p
              role="status"
              className="flex items-start gap-2 rounded-lg border border-warning/25 bg-warning-soft px-3 py-2 text-xs text-warning"
            >
              <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              {blockedReason}
            </p>
          )}
          {!canManage && (
            <p className="text-xs text-muted-foreground">
              You can read this ticket but not reply to it.
            </p>
          )}

          <div className="flex items-end gap-2">
            <Textarea
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value.slice(0, MAX_LENGTH + 1));
                if (refusal) setRefusal(null);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void handleSend();
                }
              }}
              rows={2}
              disabled={disabled}
              placeholder={
                noConversation
                  ? "There is no WhatsApp conversation to reply in."
                  : blockedReason
                    ? "Replies are not possible right now."
                    : "Write a reply to the customer…"
              }
              aria-label="Reply to the customer on WhatsApp"
              className="max-h-40 min-h-16 resize-y text-sm"
            />
            <Button onClick={() => void handleSend()} disabled={!canSend} aria-label="Send reply">
              {sending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Send className="size-4" aria-hidden />
              )}
              Send
            </Button>
          </div>

          <div className="flex items-center justify-between gap-3 text-[11px] text-muted-foreground">
            <span>Enter to send · Shift + Enter for a new line</span>
            <span className={cn("tabular-nums", tooLong && "text-destructive")} aria-live="polite">
              {draft.length} / {MAX_LENGTH}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
