import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { getDict } from "@/i18n/server";
import { yangonDateString } from "@/lib/dates";
import { listTasks } from "@/modules/tasks/tasks";
import { Badge, Card, Table } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";
import { NewTaskForm, StatusButtons } from "./forms";
import { TaskBadges } from "./badges";

type Task = Awaited<ReturnType<typeof listTasks>>[number];

export default async function TasksPage() {
  const actor = await requireActor();
  const { t } = await getDict();
  const k = t.tasks;
  const today = yangonDateString(new Date());
  const assigner = can(actor, "task.assign");
  const mine = await listTasks(db, actor, { scope: "mine" });
  const all = assigner ? await listTasks(db, actor, { scope: "all" }) : [];
  const done = assigner ? await listTasks(db, actor, { scope: "all", status: "done" }) : [];
  const staff = await db.user.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const names = new Map(staff.map((s) => [s.id, s.name]));
  const row = (task: Task, showAssignee: boolean) => (
    <tr key={task.id} data-testid="task-row">
      <td className="px-3 py-2">
        <div className="font-semibold">{task.title}</div>
        {task.description && <div className="whitespace-pre-line text-xs text-slate-600">{task.description}</div>}
        {task.doneNote && <div className="text-xs text-green-800">✓ {task.doneNote}</div>}
      </td>
      {showAssignee && <td className="px-3 py-2">{names.get(task.assigneeId) ?? "—"}</td>}
      <td className="px-3 py-2 text-xs">{names.get(task.createdBy) ?? "—"}</td>
      <td className="num px-3 py-2">{task.dueDate ? task.dueDate.toISOString().slice(0, 10) : "—"}</td>
      <td className="px-3 py-2"><TaskBadges t={t} task={task} today={today} /></td>
      <td className="px-3 py-2"><StatusButtons t={t} taskId={task.id} status={task.status} canCancel={assigner} isMine={task.assigneeId === actor.userId} /></td>
    </tr>
  );
  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">{k.title}</h1>
      <Card title={`${k.mine} (${mine.length})`}>
        {mine.length === 0 ? <p className="text-sm text-slate-500">{k.none}</p> : (
          <Table head={[k.taskTitle, k.by, k.due, t.finance.statusLabel, ""]}>{mine.map((x) => row(x, false))}</Table>
        )}
      </Card>
      {assigner && (
        <>
          <div id="new"><Card title={k.new}><NewTaskForm t={t} staff={staff} today={today} /></Card></div>
          <Card title={`${k.allOpen} (${all.length})`}>
            {all.length === 0 ? <p className="text-sm text-slate-500">{k.none}</p> : (
              <Table head={[k.taskTitle, k.assignee, k.by, k.due, t.finance.statusLabel, ""]}>{all.map((x) => row(x, true))}</Table>
            )}
          </Card>
          {done.length > 0 && (
            <Card title={k.finished}>
              <Table head={[k.taskTitle, k.assignee, k.by, k.due, t.finance.statusLabel, ""]}>{done.slice(0, 50).map((x) => row(x, true))}</Table>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
