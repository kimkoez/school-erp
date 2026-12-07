import { Badge } from "@/components/ui";
import type { Dictionary } from "@/i18n/dictionaries";

type Task = { status: "TODO" | "IN_PROGRESS" | "DONE" | "CANCELLED"; priority: "LOW" | "NORMAL" | "HIGH"; dueDate: Date | null };

export function TaskBadges({ t, task, today }: { t: Dictionary; task: Pick<Task, "status" | "priority" | "dueDate">; today: string }) {
  const due = task.dueDate ? task.dueDate.toISOString().slice(0, 10) : null;
  const overdue = due && due < today && (task.status === "TODO" || task.status === "IN_PROGRESS");
  const tone = { TODO: "slate", IN_PROGRESS: "amber", DONE: "green", CANCELLED: "slate" } as const;
  return (
    <span className="flex flex-wrap gap-1">
      <Badge tone={tone[task.status]}>{t.tasks[task.status]}</Badge>
      {task.priority === "HIGH" && <Badge tone="red">{t.tasks.HIGH}</Badge>}
      {overdue && <Badge tone="red">{t.tasks.overdue}</Badge>}
    </span>
  );
}
