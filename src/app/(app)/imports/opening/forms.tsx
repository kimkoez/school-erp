"use client";
import { useActionState } from "react";
import { Button, Field, inputCls } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { uploadOpeningAction, commitOpeningAction, cancelOpeningAction, type ImportState } from "./actions";

export function UploadForm({ t, years, today }: { t: Dictionary; years: { id: string; code: string }[]; today: string }) {
  const [state, action, pending] = useActionState<ImportState, FormData>(uploadOpeningAction, {});
  return (
    <form action={action} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-3">
        <Field label={t.imports.file}>
          <input name="file" type="file" accept=".xlsx,.csv" required className={inputCls} data-testid="import-file" />
        </Field>
        <Field label={t.imports.year}>
          <select name="academicYearId" className={inputCls}>
            {years.map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
          </select>
        </Field>
        <Field label={t.imports.asOf}>
          <input name="asOfDate" type="date" defaultValue={today} max={today} required className={inputCls} />
        </Field>
      </div>
      {state.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
      <Button type="submit" disabled={pending}>{t.imports.upload}</Button>
    </form>
  );
}

export function BatchActions({ t, batchId, canCommit }: { t: Dictionary; batchId: string; canCommit: boolean }) {
  const [cState, commit, cPending] = useActionState<ImportState, FormData>(commitOpeningAction, {});
  const [xState, cancel, xPending] = useActionState<ImportState, FormData>(cancelOpeningAction, {});
  const error = cState.error ?? xState.error;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {canCommit && (
          <form action={commit}>
            <input type="hidden" name="batchId" value={batchId} />
            <Button type="submit" disabled={cPending || xPending}>{t.imports.commit}</Button>
          </form>
        )}
        <form action={cancel}>
          <input type="hidden" name="batchId" value={batchId} />
          <Button type="submit" variant="secondary" disabled={cPending || xPending}>{t.imports.cancel}</Button>
        </form>
      </div>
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
    </div>
  );
}
