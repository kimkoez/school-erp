"use client";
import { useActionState } from "react";
import { Button, Card, Field, inputCls } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { createUserAction, saveRolesAction, setActiveAction, resetPasswordAction, type UserFormState } from "./actions";

type Role = { code: string; label: string };

function TempPassword({ t, state }: { t: Dictionary; state: UserFormState }) {
  if (!state.tempPassword) return null;
  return (
    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm">
      <div className="font-semibold">{t.users.tempPasswordTitle}</div>
      {state.email && <div className="mt-1">{state.email}</div>}
      <div className="num mt-1 select-all font-mono text-lg" data-testid="temp-password">{state.tempPassword}</div>
      <p className="mt-1 text-xs text-slate-600">{t.users.tempPasswordHelp}</p>
    </div>
  );
}

function RoleChecks({ roles, selected }: { roles: Role[]; selected: string[] }) {
  return (
    <div className="grid gap-1 sm:grid-cols-2">
      {roles.map((r) => (
        <label key={r.code} className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="roles" value={r.code} defaultChecked={selected.includes(r.code)} /> {r.label}
        </label>
      ))}
    </div>
  );
}

export function NewUserForm({ t, roles }: { t: Dictionary; roles: Role[] }) {
  const [state, action, pending] = useActionState<UserFormState, FormData>(createUserAction, {});
  if (state.done) return <Card><p className="mb-3 text-sm text-green-700">{t.users.created}</p><TempPassword t={t} state={state} /></Card>;
  return (
    <form action={action} className="space-y-4">
      <Card>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label={t.users.name}><input name="name" required className={inputCls} /></Field>
          <Field label={t.users.email}><input name="email" type="email" required className={inputCls} /></Field>
        </div>
      </Card>
      <Card title={t.users.roles}><RoleChecks roles={roles} selected={[]} /></Card>
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
      <Button type="submit" disabled={pending}>{t.common.save}</Button>
    </form>
  );
}

export function EditUserForms({ t, roles, userId, selected, isActive, isSelf }: {
  t: Dictionary; roles: Role[]; userId: string; selected: string[]; isActive: boolean; isSelf: boolean;
}) {
  const [rolesState, rolesAction, rolesPending] = useActionState<UserFormState, FormData>(saveRolesAction, {});
  const [activeState, activeAction, activePending] = useActionState<UserFormState, FormData>(setActiveAction, {});
  const [pwState, pwAction, pwPending] = useActionState<UserFormState, FormData>(resetPasswordAction, {});
  return (
    <div className="space-y-4">
      <Card title={t.users.roles}>
        {isSelf ? (
          <p className="text-sm text-slate-600">{t.users.selfNote}</p>
        ) : (
          <form action={rolesAction} className="space-y-3">
            <input type="hidden" name="userId" value={userId} />
            <RoleChecks roles={roles} selected={selected} />
            {rolesState.error && <p className="text-sm text-red-700">{rolesState.error}</p>}
            {rolesState.done && <p className="text-sm text-green-700">{t.users.saved}</p>}
            <Button type="submit" disabled={rolesPending}>{t.users.saveRoles}</Button>
          </form>
        )}
      </Card>
      {!isSelf && (
        <Card>
          <div className="flex flex-wrap gap-3">
            <form action={pwAction}>
              <input type="hidden" name="userId" value={userId} />
              <Button type="submit" variant="secondary" disabled={pwPending}>{t.users.resetPassword}</Button>
            </form>
            <form action={activeAction}>
              <input type="hidden" name="userId" value={userId} />
              <input type="hidden" name="active" value={isActive ? "false" : "true"} />
              <Button type="submit" variant="secondary" disabled={activePending}>{isActive ? t.users.deactivate : t.users.activate}</Button>
            </form>
          </div>
          {(pwState.error || activeState.error) && <p className="mt-2 text-sm text-red-700">{pwState.error ?? activeState.error}</p>}
          {activeState.done && <p className="mt-2 text-sm text-green-700">{t.users.saved}</p>}
          <div className="mt-3"><TempPassword t={t} state={pwState} /></div>
        </Card>
      )}
    </div>
  );
}
