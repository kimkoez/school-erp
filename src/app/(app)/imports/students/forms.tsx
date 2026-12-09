"use client";
import { useActionState } from "react";
import { Button, Field, inputCls } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { uploadRosterAction, commitRosterAction, cancelRosterAction, type RosterState } from "./actions";

export function RosterUploadForm({ t, years }: { t: Dictionary; years: { id: string; code: string }[] }) {
  const [state, action, pending] = useActionState<RosterState, FormData>(uploadRosterAction, {});
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        <Field label={t.imports.file}>
          <input name="file" type="file" accept=".xlsx" required className={inputCls} data-testid="roster-file" />
        </Field>
        <Field label={t.imports.year}>
          <select name="academicYearId" className={inputCls}>{years.map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}</select>
        </Field>
      </div>
      {state.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
      <Button type="submit" disabled={pending} data-testid="roster-upload">{pending ? t.roster.reading : t.imports.upload}</Button>
    </form>
  );
}

export function RosterBatchActions({ t, batchId, newCount }: { t: Dictionary; batchId: string; newCount: number }) {
  const [c, commit, cp] = useActionState<RosterState, FormData>(commitRosterAction, {});
  const [x, cancel, xp] = useActionState<RosterState, FormData>(cancelRosterAction, {});
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {newCount > 0 && (
          <form action={commit}>
            <input type="hidden" name="batchId" value={batchId} />
            <Button type="submit" disabled={cp || xp} data-testid="roster-commit">{cp ? t.roster.saving : `${t.roster.commit} (${newCount})`}</Button>
          </form>
        )}
        <form action={cancel}>
          <input type="hidden" name="batchId" value={batchId} />
          <Button type="submit" variant="secondary" disabled={cp || xp}>{t.imports.cancel}</Button>
        </form>
      </div>
      {(c.error ?? x.error) && <p className="text-sm text-red-700" role="alert">{c.error ?? x.error}</p>}
    </div>
  );
}
