"use client";
import { useActionState } from "react";
import { Button, Card, Field, inputCls } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { createStudentAction, type FormState } from "./actions";

export function StudentForm({ t, years, grades, canAssess }: {
  t: Dictionary;
  years: { id: string; code: string }[];
  grades: { id: string; code: string }[];
  canAssess: boolean;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(createStudentAction, {});
  return (
    <form action={action} className="space-y-4">
      <Card>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label={t.student.studentNo} hint={t.student.autoId}><input name="studentNo" className={inputCls} /></Field>
          <Field label={t.student.admissionDate}><input name="admissionDate" type="date" className={inputCls} /></Field>
          <Field label={`${t.student.nameMy} *`}><input name="nameMy" required className={inputCls} /></Field>
          <Field label={t.student.nameEn}><input name="nameEn" className={inputCls} /></Field>
          <Field label={t.student.phone}><input name="phone" inputMode="tel" className={inputCls} /></Field>
          <Field label={t.student.altPhone}><input name="altPhone" inputMode="tel" className={inputCls} /></Field>
        </div>
      </Card>
      <Card title={t.student.guardian}>
        <div className="grid gap-3 md:grid-cols-3">
          <Field label={t.student.guardianName}><input name="guardianName" className={inputCls} /></Field>
          <Field label={t.student.guardianPhone}><input name="guardianPhone" inputMode="tel" className={inputCls} /></Field>
          <Field label={t.student.relationship}>
            <select name="relationship" className={inputCls} defaultValue="MOTHER">
              {(["FATHER", "MOTHER", "GUARDIAN", "OTHER"] as const).map((r) => <option key={r} value={r}>{t.student[r]}</option>)}
            </select>
          </Field>
        </div>
      </Card>
      <Card title={t.student.academicYear}>
        <div className="grid gap-3 md:grid-cols-4">
          <Field label={t.student.academicYear}>
            <select name="academicYearId" className={inputCls}>
              {years.map((y) => <option key={y.id} value={y.id}>{y.code}</option>)}
            </select>
          </Field>
          <Field label={t.student.grade}>
            <select name="gradeId" className={inputCls}>
              {grades.map((g) => <option key={g.id} value={g.id}>{g.code}</option>)}
            </select>
          </Field>
          <Field label={t.student.type}>
            <select name="studentType" className={inputCls}>
              <option value="DAY">{t.student.DAY}</option>
              <option value="BOARDING">{t.student.BOARDING}</option>
            </select>
          </Field>
          <Field label={t.finance.date}><input name="startDate" type="date" className={inputCls} /></Field>
        </div>
        {canAssess && (
          <label className="mt-3 flex items-center gap-2 text-sm">
            <input type="checkbox" name="assessNow" defaultChecked /> {t.student.assessNow}
          </label>
        )}
      </Card>
      <Field label={t.student.financeNote}><textarea name="financeNote" rows={2} className={inputCls} /></Field>
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
      <Button type="submit" disabled={pending}>{t.common.save}</Button>
    </form>
  );
}
