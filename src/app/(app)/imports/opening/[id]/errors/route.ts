import { db } from "@/lib/db";
import { getActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import type { RowError } from "@/modules/imports/opening-import";

const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

/** Error report for a batch (spec §7: wrong rows as a separate report). UTF-8 with BOM so Excel shows Myanmar text. */
export async function GET(_: Request, ctx: RouteContext<"/imports/opening/[id]/errors">) {
  const actor = await getActor();
  if (!actor || !(can(actor, "student.import") || can(actor, "import.approve"))) return new Response("Forbidden", { status: 403 });
  const { id } = await ctx.params;
  const batch = await db.importBatch.findUnique({ where: { id } });
  if (!batch) return new Response("Not found", { status: 404 });
  const errors = (batch.errors as unknown as RowError[] | null) ?? [];
  const csv = ["row,student_no,column,error", ...errors.map((e) => [e.row, e.studentNo, e.column, e.message].map(esc).join(","))].join("\r\n");
  return new Response("﻿" + csv, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="import-errors-${id}.csv"`, "cache-control": "no-store" },
  });
}
