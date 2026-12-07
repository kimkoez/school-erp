"use client";
import { useActionState } from "react";
import { Button, Field, inputCls } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { changePasswordAction, type PwState } from "./actions";

export function PasswordForm({ t, submit }: { t: Dictionary["account"]; submit: string }) {
  const [state, action, pending] = useActionState<PwState, FormData>(changePasswordAction, {});
  return (
    <form action={action} className="space-y-3">
      <Field label={t.current}><input name="current" type="password" required autoComplete="current-password" className={inputCls} /></Field>
      <Field label={t.next}><input name="next" type="password" required minLength={10} autoComplete="new-password" className={inputCls} /></Field>
      <Field label={t.confirm}><input name="confirm" type="password" required minLength={10} autoComplete="new-password" className={inputCls} /></Field>
      {state.error && <p className="text-sm text-red-700">{t[state.error]}</p>}
      <Button type="submit" disabled={pending} className="w-full">{submit}</Button>
    </form>
  );
}
