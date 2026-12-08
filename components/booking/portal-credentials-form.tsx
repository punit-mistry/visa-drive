"use client";

import * as React from "react";
import { useAction, useQuery } from "convex/react";
import type { FunctionArgs } from "convex/server";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import { api } from "@/convex/_generated/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field } from "@/components/shared/form-field";
import { formatDate } from "@/lib/helpers/format";
import { convexErrorData, friendlyError } from "@/lib/helpers/error-messages";
import { cn } from "@/lib/utils";

/**
 * Login for the EXTERNAL visa-appointment portal.
 *
 * Secrets are held in component state only while typing and are cleared the
 * moment a save succeeds. Nothing here is logged, written to storage, or
 * pre-filled: "Update credentials" starts from an empty form (question text is
 * kept, because it is not secret and saves retyping).
 */

export type PortalCredentialTarget = FunctionArgs<
  typeof api.appointmentCredentials.save
>["target"];

const REVEAL_SECONDS = 60;
const QUESTION_COUNT = 3;

interface QuestionDraft {
  question: string;
  answer: string;
}

const blankQuestions = (): QuestionDraft[] =>
  Array.from({ length: QUESTION_COUNT }, () => ({ question: "", answer: "" }));

/** Mirrors the server's bounds in `appointmentCredentials.save`. */
function validate(
  loginId: string,
  password: string,
  questions: QuestionDraft[],
): {
  loginId?: string;
  password?: string;
  questions: { question?: string; answer?: string }[];
  any: boolean;
} {
  const out: ReturnType<typeof validate> = {
    questions: questions.map(() => ({})),
    any: false,
  };
  const bad = (text: string, min: number) =>
    text.trim().length < min || text.trim().length > 200;
  if (bad(loginId, 1)) out.loginId = "Enter the login ID (up to 200 characters).";
  if (bad(password, 1)) out.password = "Enter the password (up to 200 characters).";
  questions.forEach((q, i) => {
    if (bad(q.question, 3)) {
      out.questions[i].question = "Enter the question (3 to 200 characters).";
    }
    if (bad(q.answer, 1)) out.questions[i].answer = "Enter the answer.";
  });
  out.any =
    Boolean(out.loginId || out.password) ||
    out.questions.some((q) => q.question || q.answer);
  return out;
}

function SecretInput({
  id,
  value,
  onChange,
  autoComplete,
  label,
  disabled,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: string;
  label: string;
  disabled?: boolean;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
}) {
  const [visible, setVisible] = React.useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        type={visible ? "text" : "password"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        autoCapitalize="off"
        spellCheck={false}
        maxLength={200}
        disabled={disabled}
        aria-describedby={describedBy}
        aria-invalid={invalid}
        className="pr-10"
      />
      <button
        type="button"
        onClick={() => setVisible((current) => !current)}
        aria-label={visible ? `Hide ${label}` : `Show ${label}`}
        aria-pressed={visible}
        className="focus-brand absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-muted-foreground hover:text-foreground"
      >
        {visible ? (
          <EyeOff className="size-4" aria-hidden />
        ) : (
          <Eye className="size-4" aria-hidden />
        )}
      </button>
    </div>
  );
}

export interface PortalCredentialsFormProps {
  target: PortalCredentialTarget;
  /** Show a "Reveal" button (staff and agents who hold the permission). */
  allowReveal?: boolean;
  /** Called after credentials were saved. */
  onSaved?: () => void;
  className?: string;
}

export function PortalCredentialsForm({
  target,
  allowReveal = false,
  onSaved,
  className,
}: PortalCredentialsFormProps) {
  const summary = useQuery(api.appointmentCredentials.getSummary, { target });
  const save = useAction(api.appointmentCredentials.save);

  const [editing, setEditing] = React.useState(false);
  const [loginId, setLoginId] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [questions, setQuestions] = React.useState<QuestionDraft[]>(blankQuestions);
  const [saving, setSaving] = React.useState(false);
  const [tried, setTried] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  if (summary === undefined) {
    return (
      <div className={cn("space-y-3", className)}>
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-10 w-full rounded-md" />
        <Skeleton className="h-10 w-full rounded-md" />
      </div>
    );
  }

  const showForm = !summary.exists || editing;
  const problems = validate(loginId, password, questions);

  function clearSecrets(keepQuestions: boolean) {
    setLoginId("");
    setPassword("");
    setQuestions((current) =>
      keepQuestions
        ? current.map((q) => ({ question: q.question, answer: "" }))
        : blankQuestions(),
    );
    setTried(false);
    setError(null);
  }

  function startEditing() {
    if (!summary) return;
    clearSecrets(false);
    // Question wording is not secret; only the answers must be re-entered.
    setQuestions(
      Array.from({ length: QUESTION_COUNT }, (_, i) => ({
        question: summary.questions[i] ?? "",
        answer: "",
      })),
    );
    setEditing(true);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setTried(true);
    setError(null);
    if (problems.any) return;

    setSaving(true);
    try {
      await save({
        target,
        loginId: loginId.trim(),
        password: password.trim(),
        securityQuestions: questions.map((q) => ({
          question: q.question.trim(),
          answer: q.answer.trim(),
        })),
      });
      clearSecrets(false);
      setEditing(false);
      toast.success("Appointment portal credentials saved.");
      onSaved?.();
    } catch (caught) {
      const code = convexErrorData(caught)?.code;
      setError(
        code === "CREDENTIALS_NOT_CONFIGURED"
          ? "Secure storage for these credentials is not switched on yet, so nothing was saved. Please contact VisaDrive and we will sort it out."
          : friendlyError(caught, "Could not save the credentials."),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className={cn("space-y-5", className)}>
      <div className="flex items-start gap-3 rounded-xl border border-info/20 bg-info-soft p-4 text-sm">
        <Info className="mt-0.5 size-4 shrink-0 text-info" aria-hidden />
        <div className="space-y-1">
          <p className="font-medium text-foreground">
            This is the login for the visa appointment portal, not your VisaDrive account
          </p>
          <p className="leading-relaxed text-muted-foreground">
            We use it only to book your appointment date on the official appointment
            website. It is stored encrypted, and every time someone on our team views
            it, that is recorded.
          </p>
        </div>
      </div>

      {!showForm && summary.exists ? (
        <div className="space-y-4 rounded-xl border border-border bg-card p-4">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-success-soft text-success">
              <CheckCircle2 className="size-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-medium">
                Saved. Login ID{" "}
                <span className="font-mono">{summary.loginIdHint ?? "•••"}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                Updated {formatDate(summary.updatedAt, "medium")}. The password and
                security answers are stored but never shown here.
              </p>
            </div>
          </div>

          {summary.questions.length > 0 && (
            <ul className="space-y-1 text-xs text-muted-foreground">
              {summary.questions.map((question, index) => (
                <li key={`${index}-${question}`} className="flex gap-2">
                  <KeyRound className="mt-0.5 size-3 shrink-0" aria-hidden />
                  <span className="min-w-0 break-words">{question}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={startEditing}>
              Update credentials
            </Button>
            {allowReveal && <RevealButton target={target} />}
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-5" noValidate>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Login ID"
              required
              error={tried ? problems.loginId : undefined}
            >
              <Input
                value={loginId}
                onChange={(event) => setLoginId(event.target.value)}
                autoComplete="off"
                autoCapitalize="off"
                spellCheck={false}
                maxLength={200}
                disabled={saving}
              />
            </Field>
            <Field
              label="Password"
              required
              error={tried ? problems.password : undefined}
            >
              <SecretInput
                value={password}
                onChange={setPassword}
                autoComplete="new-password"
                label="password"
                disabled={saving}
              />
            </Field>
          </div>

          <div className="space-y-3">
            <p className="text-sm font-medium">Security questions</p>
            <p className="text-xs text-muted-foreground">
              Enter the three questions the portal asks you, and your answers.
            </p>
            {questions.map((q, index) => (
              <div
                key={index}
                className="grid gap-3 rounded-xl border border-border bg-surface p-3 sm:grid-cols-2"
              >
                <Field
                  label={`Question ${index + 1}`}
                  required
                  error={tried ? problems.questions[index].question : undefined}
                >
                  <Input
                    value={q.question}
                    onChange={(event) =>
                      setQuestions((current) =>
                        current.map((item, i) =>
                          i === index ? { ...item, question: event.target.value } : item,
                        ),
                      )
                    }
                    autoComplete="off"
                    maxLength={200}
                    disabled={saving}
                  />
                </Field>
                <Field
                  label={`Answer ${index + 1}`}
                  required
                  error={tried ? problems.questions[index].answer : undefined}
                >
                  <SecretInput
                    value={q.answer}
                    onChange={(value) =>
                      setQuestions((current) =>
                        current.map((item, i) =>
                          i === index ? { ...item, answer: value } : item,
                        ),
                      )
                    }
                    autoComplete="new-password"
                    label={`answer ${index + 1}`}
                    disabled={saving}
                  />
                </Field>
              </div>
            ))}
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
            >
              {error}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving}>
              {saving ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <ShieldCheck className="size-4" aria-hidden />
              )}
              {summary.exists ? "Save new credentials" : "Save credentials"}
            </Button>
            {summary.exists && (
              <Button
                type="button"
                variant="ghost"
                disabled={saving}
                onClick={() => {
                  clearSecrets(false);
                  setEditing(false);
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

/* --------------------------------- reveal --------------------------------- */

interface Revealed {
  loginId: string;
  password: string;
  securityQuestions: { question: string; answer: string }[];
}

function RevealButton({ target }: { target: PortalCredentialTarget }) {
  const reveal = useAction(api.appointmentCredentials.reveal);
  const [loading, setLoading] = React.useState(false);
  const [revealed, setRevealed] = React.useState<Revealed | null>(null);
  const [secondsLeft, setSecondsLeft] = React.useState(REVEAL_SECONDS);

  const close = React.useCallback(() => setRevealed(null), []);

  // Auto-hide: tick once a second and close at zero. The cleanup also runs on
  // unmount, so revealed values never outlive the component.
  React.useEffect(() => {
    if (!revealed) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((current) => {
        if (current <= 1) {
          window.clearInterval(timer);
          setRevealed(null);
          return REVEAL_SECONDS;
        }
        return current - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [revealed]);

  async function onReveal() {
    setLoading(true);
    try {
      setSecondsLeft(REVEAL_SECONDS);
      setRevealed(await reveal({ target }));
    } catch (caught) {
      const code = convexErrorData(caught)?.code;
      toast.error(
        code === "CREDENTIALS_NOT_CONFIGURED"
          ? "Secure credential storage is not switched on, so nothing can be shown."
          : friendlyError(caught, "Could not reveal the credentials."),
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Button type="button" variant="outline" onClick={onReveal} disabled={loading}>
        {loading ? (
          <Loader2 className="size-4 animate-spin" aria-hidden />
        ) : (
          <Eye className="size-4" aria-hidden />
        )}
        Reveal
      </Button>

      <Dialog open={revealed !== null} onOpenChange={(open) => !open && close()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Appointment portal credentials</DialogTitle>
            <DialogDescription>
              Viewing these is recorded in the audit log. They hide automatically in{" "}
              {secondsLeft} seconds.
            </DialogDescription>
          </DialogHeader>

          {revealed && (
            <dl className="space-y-3 text-sm">
              <RevealRow label="Login ID" value={revealed.loginId} />
              <RevealRow label="Password" value={revealed.password} />
              {revealed.securityQuestions.map((q, index) => (
                <div
                  key={index}
                  className="rounded-lg border border-border bg-surface p-3"
                >
                  <dt className="text-xs text-muted-foreground">{q.question}</dt>
                  <dd className="mt-1 break-all font-mono">{q.answer}</dd>
                </div>
              ))}
            </dl>
          )}

          <DialogFooter>
            <Button type="button" onClick={close}>
              Hide now
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function RevealRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface p-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-all font-mono">{value}</dd>
    </div>
  );
}
