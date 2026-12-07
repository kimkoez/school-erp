"use client";
import { useActionState } from "react";
import { Button, Field, inputCls } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { loginAction, type LoginState } from "./actions";

export function LoginForm({ t }: { t: Dictionary["login"] }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, {});
  return (
    <form action={action} className="space-y-4">
      <Field label={t.email}>
        <input name="email" type="email" required autoComplete="username" className={inputCls} />
      </Field>
      <Field label={t.password}>
        <input name="password" type="password" required autoComplete="current-password" className={inputCls} />
      </Field>
      {state.error && <p className="text-sm text-red-700">{state.error === "tooMany" ? t.tooMany : t.failed}</p>}
      <Button type="submit" disabled={pending} className="w-full">
        {t.submit}
      </Button>
    </form>
  );
}
