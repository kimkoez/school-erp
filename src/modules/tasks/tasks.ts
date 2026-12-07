import { z } from "zod";
import type { Db } from "@/lib/db";
import { type Actor, can, requirePermission } from "@/modules/auth/permissions";
import { audit } from "@/modules/audit/audit";
import { DomainError } from "@/modules/common/errors";

/** Staff job tasks: assigners (task.assign) create/cancel; the assignee moves their own task along. */
export const NewTaskInput = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).optional().transform((v) => v || undefined),
  assigneeId: z.string().min(1),
  dueDate: z
    .string()
    .optional()
    .transform((v) => (v ? new Date(`${v}T00:00:00Z`) : undefined)),
  priority: z.enum(["LOW", "NORMAL", "HIGH"]).default("NORMAL"),
});

export async function createTask(db: Db, actor: Actor, raw: z.input<typeof NewTaskInput>) {
  requirePermission(actor, "task.assign");
  const input = NewTaskInput.parse(raw);
  const assignee = await db.user.findUnique({ where: { id: input.assigneeId } });
  if (!assignee || !assignee.isActive) throw new DomainError("BAD_ASSIGNEE", "ဝန်ထမ်း မတွေ့ပါ");
  return db.$transaction(async (tx) => {
    const t = await tx.staffTask.create({ data: { ...input, createdBy: actor.userId } });
    await audit(tx, actor, "task.create", "StaffTask", t.id, { after: { title: t.title, assigneeId: t.assigneeId, dueDate: t.dueDate } });
    return t;
  });
}

const FLOW: Record<string, string[]> = { TODO: ["IN_PROGRESS", "DONE"], IN_PROGRESS: ["TODO", "DONE"], DONE: ["IN_PROGRESS"], CANCELLED: [] };

export async function setTaskStatus(db: Db, actor: Actor, taskId: string, status: "TODO" | "IN_PROGRESS" | "DONE" | "CANCELLED", note?: string) {
  return db.$transaction(async (tx) => {
    const t = await tx.staffTask.findUniqueOrThrow({ where: { id: taskId } });
    const isAssigner = can(actor, "task.assign");
    if (status === "CANCELLED") {
      if (!isAssigner) throw new DomainError("FORBIDDEN", "တာဝန်ပေးသူသာ ပယ်ဖျက်နိုင်ပါသည်");
    } else {
      if (t.assigneeId !== actor.userId && !isAssigner) throw new DomainError("FORBIDDEN", "ကိုယ့်တာဝန်ကိုသာ ပြောင်းနိုင်ပါသည်");
      if (!FLOW[t.status].includes(status)) throw new DomainError("BAD_STATUS", "ဤအခြေအနေသို့ ပြောင်း၍ မရပါ");
    }
    const u = await tx.staffTask.update({
      where: { id: taskId },
      data: { status, completedAt: status === "DONE" ? new Date() : null, doneNote: status === "DONE" ? note?.trim() || null : t.doneNote },
    });
    await audit(tx, actor, "task.status", "StaffTask", taskId, { before: { status: t.status }, after: { status }, reason: note });
    return u;
  });
}

/** My open tasks, or (assigners) everyone's. Overdue first, then by due date. */
export async function listTasks(db: Db, actor: Actor, opts: { scope: "mine" | "all"; status?: "open" | "done" }) {
  if (opts.scope === "all") requirePermission(actor, "task.assign");
  const statusWhere = opts.status === "done" ? { status: { in: ["DONE", "CANCELLED"] as ("DONE" | "CANCELLED")[] } } : { status: { in: ["TODO", "IN_PROGRESS"] as ("TODO" | "IN_PROGRESS")[] } };
  return db.staffTask.findMany({
    where: { ...(opts.scope === "mine" ? { assigneeId: actor.userId } : {}), ...statusWhere },
    orderBy: [{ dueDate: { sort: "asc", nulls: "last" } }, { priority: "desc" }, { createdAt: "asc" }],
    take: 300,
  });
}
