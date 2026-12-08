"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAction, useQuery } from "convex/react";
import { Check, Copy, KeyRound, Loader2, ShieldAlert } from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Field } from "@/components/shared/form-field";
import { friendlyError } from "@/lib/helpers/error-messages";
import { formatDateTime } from "@/lib/helpers/format";

/**
 * Appointment-portal credentials for one booking, as staff see them.
 *
 * The caller mounts this only for someone the server will let in (a holder of
 * `credential:reveal`, or the assigned agent), because a refused query throws
 * during render. The server still decides every call; this only hides controls.
 *
 * Secrets live in component state for as long as the reveal dialog is open and
 * are never logged, persisted or put in a URL. Closing the dialog, the 60
 * second timer and unmounting all clear them.
 */

const REVEAL_SECONDS = 60;
const QUESTION_COUNT = 3;

type Revealed = {
  loginId: string;
  password: string;
  securityQuestions: { question: string; answer: string }[];
};

export function CredentialsPanel({
  applicationId,
  canWrite,
  title = "Appointment portal credentials",
  description,
}: {
  applicationId: Id<"applications">;
  /** Holders of `credential:reveal` only; the assigned agent can read, not write. */
  canWrite: boolean;
  title?: string;
  description?: string;
}) {
  const summary = useQuery(api.appointmentCredentials.getSummary, {
    target: { kind: "application", applicationId },
  });
  const [revealOpen, setRevealOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="size-4" aria-hidden />
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p className="text-xs text-muted-foreground">
          {description ??
            "Login for the external visa appointment portal, not a VisaDrive login. Every reveal is recorded."}
        </p>

        {summary === undefined ? (
          <div className="space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ) : !summary.exists ? (
          <p className="text-muted-foreground">No credentials saved yet.</p>
        ) : (
          <div className="space-y-3">
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Login ID
              </p>
              <p className="mt-1 font-mono">{summary.loginIdHint}</p>
            </div>
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">
                Security questions
              </p>
              <ol className="mt-1 list-decimal space-y-1 pl-5">
                {summary.questions.map((question, index) => (
                  <li key={index}>{question}</li>
                ))}
              </ol>
            </div>
            {summary.updatedAt && (
              <p className="text-xs text-muted-foreground">
                Updated {formatDateTime(summary.updatedAt)}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {summary?.exists && (
            <Button size="sm" variant="outline" onClick={() => setRevealOpen(true)}>
              <ShieldAlert className="size-4" aria-hidden />
              Reveal
            </Button>
          )}
          {canWrite && summary !== undefined && (
            <Button size="sm" variant="outline" onClick={() => setUpdateOpen(true)}>
              {summary.exists ? "Update" : "Add credentials"}
            </Button>
          )}
        </div>
      </CardContent>

      {revealOpen && (
        <RevealDialog
          applicationId={applicationId}
          onClose={() => setRevealOpen(false)}
        />
      )}
      {updateOpen && summary && (
        <UpdateDialog
          applicationId={applicationId}
          existingQuestions={summary.questions}
          onClose={() => setUpdateOpen(false)}
        />
      )}
    </Card>
  );
}

/* --------------------------------- reveal --------------------------------- */

function RevealDialog({
  applicationId,
  onClose,
}: {
  applicationId: Id<"applications">;
  onClose: () => void;
}) {
  const reveal = useAction(api.appointmentCredentials.reveal);
  const [data, setData] = useState<Revealed | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(REVEAL_SECONDS);
  const started = useRef(false);

  // Fetch once when the dialog opens. Opening it is the act of revealing, and
  // the server records it before it decrypts anything.
  const run = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await reveal({ target: { kind: "application", applicationId } });
      setData(result);
      setSecondsLeft(REVEAL_SECONDS);
    } catch (caught) {
      setError(friendlyError(caught, "Could not reveal the credentials."));
    } finally {
      setLoading(false);
    }
  }, [reveal, applicationId]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
  }, [run]);

  // Auto-hide: count down while values are on screen, then drop them.
  useEffect(() => {
    if (!data) return;
    const timer = setInterval(() => {
      setSecondsLeft((left) => left - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [data]);

  // Drop the values when the window closes, whether or not the countdown has
  // ticked down yet.
  useEffect(() => {
    if (!data) return;
    const timer = setTimeout(() => setData(null), REVEAL_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [data]);

  // Nothing survives the dialog.
  useEffect(() => () => setData(null), []);

  function close() {
    setData(null);
    onClose();
  }

  const hidden = !loading && !error && data === null;

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Appointment portal credentials</DialogTitle>
          <DialogDescription>
            Access is logged. Your name, the time and this booking are recorded each time
            these are revealed. Do not share them or paste them into chats.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 text-sm">
          {loading && (
            <p className="flex items-center gap-2 text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />
              Decrypting…
            </p>
          )}
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {hidden && (
            <p className="text-muted-foreground">
              The credentials were hidden after {REVEAL_SECONDS} seconds. Reveal them again
              if you still need them; that is logged as a new access.
            </p>
          )}
          {data && (
            <>
              <SecretRow label="Login ID" value={data.loginId} />
              <SecretRow label="Password" value={data.password} />
              {data.securityQuestions.map((item, index) => (
                <div key={index} className="space-y-2 rounded-lg border border-border p-3">
                  <p className="text-xs text-muted-foreground">
                    Question {index + 1}: {item.question}
                  </p>
                  <SecretRow label="Answer" value={item.answer} />
                </div>
              ))}
              <p className="text-xs text-muted-foreground" aria-live="off">
                Hides automatically in {Math.max(secondsLeft, 0)}s.
              </p>
            </>
          )}
        </div>

        <DialogFooter>
          {hidden && (
            <Button
              variant="outline"
              onClick={() => {
                void run();
              }}
            >
              Reveal again
            </Button>
          )}
          <Button onClick={close}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SecretRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success(`${label} copied.`);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Could not copy. Select the text and copy it by hand.");
    }
  }

  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="mt-0.5 break-all font-mono">{value}</p>
      </div>
      <Button
        type="button"
        size="icon"
        variant="outline"
        className="size-8 shrink-0"
        onClick={copy}
        aria-label={`Copy ${label.toLowerCase()}`}
      >
        {copied ? (
          <Check className="size-3.5" aria-hidden />
        ) : (
          <Copy className="size-3.5" aria-hidden />
        )}
      </Button>
    </div>
  );
}

/* --------------------------------- update --------------------------------- */

function UpdateDialog({
  applicationId,
  existingQuestions,
  onClose,
}: {
  applicationId: Id<"applications">;
  existingQuestions: string[];
  onClose: () => void;
}) {
  const save = useAction(api.appointmentCredentials.save);
  const [loginId, setLoginId] = useState("");
  const [password, setPassword] = useState("");
  const [questions, setQuestions] = useState(() =>
    Array.from({ length: QUESTION_COUNT }, (_, i) => existingQuestions[i] ?? ""),
  );
  const [answers, setAnswers] = useState<string[]>(() =>
    Array.from({ length: QUESTION_COUNT }, () => ""),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Drop whatever was typed when the dialog goes away.
  useEffect(
    () => () => {
      setPassword("");
      setAnswers(["", "", ""]);
    },
    [],
  );

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;

    if (!loginId.trim() || !password.trim()) {
      setError("Enter the login ID and the password.");
      return;
    }
    for (let i = 0; i < QUESTION_COUNT; i++) {
      if (questions[i].trim().length < 3) {
        setError(`Enter security question ${i + 1}.`);
        return;
      }
      if (!answers[i].trim()) {
        setError(`Enter the answer to security question ${i + 1}.`);
        return;
      }
    }

    setSaving(true);
    setError(null);
    try {
      await save({
        target: { kind: "application", applicationId },
        loginId: loginId.trim(),
        password,
        securityQuestions: questions.map((question, i) => ({
          question: question.trim(),
          answer: answers[i].trim(),
        })),
      });
      toast.success("Credentials saved.");
      setLoginId("");
      setPassword("");
      setAnswers(["", "", ""]);
      onClose();
    } catch (caught) {
      setError(friendlyError(caught, "Could not save the credentials."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form onSubmit={submit} noValidate autoComplete="off">
          <DialogHeader>
            <DialogTitle>Update appointment portal credentials</DialogTitle>
            <DialogDescription>
              Saving replaces everything stored. Existing values cannot be shown here, so
              enter all of them again. The change is logged; the values are not.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <Field label="Login ID" required htmlFor="cred-login">
              <Input
                id="cred-login"
                value={loginId}
                onChange={(event) => setLoginId(event.target.value)}
                autoComplete="off"
              />
            </Field>
            <Field label="Password" required htmlFor="cred-password">
              <Input
                id="cred-password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
              />
            </Field>

            {questions.map((question, index) => (
              <div key={index} className="space-y-3 rounded-lg border border-border p-3">
                <Field label={`Security question ${index + 1}`} required htmlFor={`cred-q-${index}`}>
                  <Input
                    id={`cred-q-${index}`}
                    value={question}
                    onChange={(event) =>
                      setQuestions((list) =>
                        list.map((q, i) => (i === index ? event.target.value : q)),
                      )
                    }
                    autoComplete="off"
                  />
                </Field>
                <Field label="Answer" required htmlFor={`cred-a-${index}`}>
                  <Input
                    id={`cred-a-${index}`}
                    type="password"
                    value={answers[index]}
                    onChange={(event) =>
                      setAnswers((list) =>
                        list.map((a, i) => (i === index ? event.target.value : a)),
                      )
                    }
                    autoComplete="new-password"
                  />
                </Field>
              </div>
            ))}

            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Save credentials
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
