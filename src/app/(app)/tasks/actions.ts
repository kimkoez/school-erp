"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { DomainError } from "@/modules/common/errors";
import { createTask, setTaskStatus } from "@/modules/tasks/tasks";

export type TaskState = { error?: string; ok?: boolean };

function fail(e: unknown): TaskState {
  if (e instanceof DomainError) return { error: e.message };
  if (e && typeof e === "object" && "issues" in e) return { error: "ခေါင်းစဉ်နှင့် ဝန်ထမ်း ရွေးပါ။" };
  throw e;
}

export async function createTaskAction(_: TaskState, fd: FormData): Promise<TaskState> {
  const actor = await requireActor("task.assign");
  try {
    await createTask(db, actor, {
      title: String(fd.get("title") ?? ""),
      description: String(fd.get("description") ?? ""),
      assigneeId: String(fd.get("assigneeId") ?? ""),
      dueDate: String(fd.get("dueDate") ?? "") || undefined,
      priority: (String(fd.get("priority") ?? "NORMAL") as "LOW" | "NORMAL" | "HIGH"),
    });
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/tasks");
  revalidatePath("/");
  return { ok: true };
}

export async function setStatusAction(_: TaskState, fd: FormData): Promise<TaskState> {
  const actor = await requireActor();
  try {
    await setTaskStatus(db, actor, String(fd.get("taskId")), String(fd.get("status")) as "TODO" | "IN_PROGRESS" | "DONE" | "CANCELLED", String(fd.get("note") ?? "") || undefined);
  } catch (e) {
    return fail(e);
  }
  revalidatePath("/tasks");
  revalidatePath("/");
  return { ok: true };
}
