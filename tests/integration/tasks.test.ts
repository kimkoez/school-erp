import { describe, it, expect, beforeEach } from "vitest";
import { db, buildWorld, cashier, actor } from "../helpers";
import { createTask, setTaskStatus, listTasks } from "@/modules/tasks/tasks";

const principal = actor("u-principal", "PRINCIPAL");
const sa = actor("u-sa", "SUPER_ADMIN");

beforeEach(async () => {
  await buildWorld();
  for (const id of ["u-cashier", "u-principal", "u-sa"]) {
    await db.user.create({ data: { id, name: id, email: `${id}@example.test` } });
  }
});

describe("staff tasks", () => {
  it("principal / super admin assign; assignee moves own task; only assigners cancel", async () => {
    const t = await createTask(db, principal, { title: "ကျောင်းလခ စာရင်းစစ်", assigneeId: "u-cashier", dueDate: "2026-12-10", priority: "HIGH" });
    await createTask(db, sa, { title: "ပြေစာ စုစည်း", assigneeId: "u-cashier" });
    await expect(createTask(db, cashier, { title: "x", assigneeId: "u-principal" })).rejects.toThrow();
    await expect(createTask(db, principal, { title: "x", assigneeId: "nobody" })).rejects.toThrow(/BAD_ASSIGNEE|မတွေ့/);

    const mine = await listTasks(db, cashier, { scope: "mine" });
    expect(mine.map((x) => x.title)).toEqual(["ကျောင်းလခ စာရင်းစစ်", "ပြေစာ စုစည်း"]); // dated first
    await expect(listTasks(db, cashier, { scope: "all" })).rejects.toThrow();

    await setTaskStatus(db, cashier, t.id, "IN_PROGRESS");
    const done = await setTaskStatus(db, cashier, t.id, "DONE", "ပြီးပါပြီ");
    expect([done.status, done.doneNote, done.completedAt !== null]).toEqual(["DONE", "ပြီးပါပြီ", true]);
    await expect(setTaskStatus(db, cashier, mine[1].id, "CANCELLED")).rejects.toThrow();
    await setTaskStatus(db, principal, mine[1].id, "CANCELLED");
    await expect(setTaskStatus(db, principal, mine[1].id, "TODO")).rejects.toThrow();
    expect(await listTasks(db, cashier, { scope: "mine" })).toHaveLength(0);
    expect(await listTasks(db, principal, { scope: "all", status: "done" })).toHaveLength(2);
    expect(await db.auditLog.count({ where: { entityType: "StaffTask" } })).toBe(5);
  });
});
