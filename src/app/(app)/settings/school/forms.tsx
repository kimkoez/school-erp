"use client";
import { useActionState } from "react";
import { Button, Card, Field, inputCls } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { saveSchoolAction, addAccountAction, toggleAccountAction, uploadLogoAction, removeLogoAction, type SettingsState } from "./actions";

type School = { nameMy: string; nameEn: string; addressMy: string | null; addressEn: string | null; phone: string | null; email: string | null };

export function SchoolForm({ t, school, selfConfirm }: { t: Dictionary; school: School; selfConfirm: string }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveSchoolAction, {});
  const s = t.school;
  return (
    <form action={action} className="space-y-4">
      <Card>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label={s.nameMy}><input name="nameMy" required defaultValue={school.nameMy} className={inputCls} /></Field>
          <Field label={s.nameEn}><input name="nameEn" required defaultValue={school.nameEn} className={inputCls} /></Field>
          <Field label={s.addressMy}><input name="addressMy" defaultValue={school.addressMy ?? ""} className={inputCls} /></Field>
          <Field label={s.addressEn}><input name="addressEn" defaultValue={school.addressEn ?? ""} className={inputCls} /></Field>
          <Field label={s.phone}><input name="phone" defaultValue={school.phone ?? ""} className={inputCls} /></Field>
          <Field label={s.email}><input name="email" type="email" defaultValue={school.email ?? ""} className={inputCls} /></Field>
        </div>
      </Card>
      <Card title={t.pay.selfConfirmTitle}>
        {(["CASH_ONLY", "NONE", "ALL"] as const).map((m) => (
          <label key={m} className="flex items-center gap-2 py-1 text-sm">
            <input type="radio" name="selfConfirm" value={m} defaultChecked={selfConfirm === m} /> {t.pay[`self${m}`]}
          </label>
        ))}
      </Card>
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
      {state.ok && <p className="text-sm text-green-700">{s.saved}</p>}
      <Button type="submit" disabled={pending}>{t.common.save}</Button>
    </form>
  );
}

export function AddAccountForm({ t, methods }: { t: Dictionary; methods: { code: string; name: string }[] }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(addAccountAction, {});
  const s = t.school;
  return (
    <form action={action} className="grid items-end gap-3 md:grid-cols-4">
      <Field label={s.accountName}><input name="name" required className={inputCls} /></Field>
      <Field label={s.accountMethod}>
        <select name="methodCode" className={inputCls}>{methods.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}</select>
      </Field>
      <Field label={s.last4}><input name="last4" inputMode="numeric" maxLength={4} className={inputCls} /></Field>
      <Button type="submit" disabled={pending}>{s.addAccount}</Button>
      {state.error && <p className="text-sm text-red-700 md:col-span-4">{state.error}</p>}
    </form>
  );
}

export function ToggleAccount({ t, id, active }: { t: Dictionary; id: string; active: boolean }) {
  const [, action, pending] = useActionState<SettingsState, FormData>(toggleAccountAction, {});
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={String(!active)} />
      <button disabled={pending} className="text-xs text-brand underline">{active ? t.school.deactivate : t.school.activate}</button>
    </form>
  );
}

export function LogoForm({ t, logoUrl }: { t: Dictionary; logoUrl: string | null }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(uploadLogoAction, {});
  const [, remove, removing] = useActionState<SettingsState, FormData>(removeLogoAction, {});
  const s = t.school;
  return (
    <Card title={s.logo}>
      <div className="flex flex-wrap items-start gap-4">
        <div className="flex h-28 w-28 items-center justify-center rounded border border-dashed border-slate-300 bg-slate-50">
          {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route */}
          {logoUrl ? <img src={logoUrl} alt="logo" className="max-h-24 max-w-24 object-contain" data-testid="logo-preview" /> : <span className="text-xs text-slate-400">{s.noLogo}</span>}
        </div>
        <div className="flex-1 space-y-2">
          <form action={action} className="flex flex-wrap items-center gap-2">
            <input type="file" name="logo" accept="image/png,image/jpeg,image/webp" required className="text-sm" data-testid="logo-file" />
            <Button type="submit" disabled={pending}>{s.uploadLogo}</Button>
          </form>
          <p className="text-xs text-slate-500">{s.logoHint}</p>
          {state.error && <p className="text-sm text-red-700">{state.error}</p>}
          {state.ok && <p className="text-sm text-green-700">{s.saved}</p>}
          {logoUrl && (
            <form action={remove}>
              <button disabled={removing} className="text-xs text-red-700 underline">{s.removeLogo}</button>
            </form>
          )}
        </div>
      </div>
    </Card>
  );
}
