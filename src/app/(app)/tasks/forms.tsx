"use client";
import { useActionState, useRef, useEffect } from "react";
import { Button, Field, inputCls } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { createTaskAction, setStatusAction, type TaskState } from "./actions";

export function NewTaskForm({ t, staff, today }: { t: Dictionary; staff: { id: string; name: string }[]; today: string }) {
  const [state, action, pending] = useActionState<TaskState, FormData>(createTaskAction, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.ok) ref.current?.reset();
  }, [state]);
  const k = t.tasks;
  return (
    <form ref={ref} action={action} className="space-y-3">
      <div className="grid gap-3 md:grid-cols-2">
        <Field label={k.taskTitle}><input name="title" required maxLength={200} className={inputCls} data-testid="task-title" /></Field>
        <Field label={k.assignee}>
          <select name="assigneeId" required className={inputCls} data-testid="task-assignee" defaultValue="">
            <option value="" disabled>—</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label={k.due}><input name="dueDate" type="date" min={today} className={inputCls} /></Field>
        <Field label={k.priority}>
          <select name="priority" defaultValue="NORMAL" className={inputCls}>
            {(["HIGH", "NORMAL", "LOW"] as const).map((p) => <option key={p} value={p}>{k[p]}</option>)}
          </select>
        </Field>
      </div>
      <Field label={k.details}><textarea name="description" rows={2} maxLength={2000} className={inputCls} /></Field>
      {state.error && <p className="text-sm text-red-700">{state.error}</p>}
      {state.ok && <p className="text-sm text-green-700">{k.assigned}</p>}
      <Button type="submit" disabled={pending} data-testid="task-submit">{k.assign}</Button>
    </form>
  );
}

export function StatusButtons({ t, taskId, status, canCancel, isMine }: { t: Dictionary; taskId: string; status: string; canCancel: boolean; isMine: boolean }) {
  const [state, action, pending] = useActionState<TaskState, FormData>(setStatusAction, {});
  const k = t.tasks;
  const btn = (to: string, label: string, extra?: React.ReactNode) => (
    <form action={action} className="flex items-center gap-1">
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="status" value={to} />
      {extra}
      <button disabled={pending} className="rounded border border-slate-300 bg-white px-2 py-1 text-xs hover:bg-slate-100" data-testid={`task-${to}`}>{label}</button>
    </form>
  );
  return (
    <div className="flex flex-wrap items-center gap-1">
      {isMine && status === "TODO" && btn("IN_PROGRESS", `▶ ${k.start}`)}
      {isMine && (status === "TODO" || status === "IN_PROGRESS") && btn("DONE", `✓ ${k.done}`, <input name="note" placeholder={k.doneNote} className="w-32 rounded border border-slate-300 px-1 py-1 text-xs" />)}
      {canCancel && (status === "TODO" || status === "IN_PROGRESS") && btn("CANCELLED", k.cancel)}
      {state.error && <span className="text-xs text-red-700">{state.error}</span>}
    </div>
  );
}
