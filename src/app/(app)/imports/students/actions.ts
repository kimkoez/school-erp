"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { DomainError } from "@/modules/common/errors";
import { previewRosterImport, commitRosterImport, cancelRosterImport } from "@/modules/imports/roster-import";

export type RosterState = { error?: string };
const message = (e: unknown) => {
  if (e instanceof DomainError) return e.message;
  throw e;
};

export async function uploadRosterAction(_: RosterState, fd: FormData): Promise<RosterState> {
  const actor = await requireActor("student.import");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "ဖိုင် ရွေးပါ" };
  let id: string;
  try {
    id = (await previewRosterImport(db, actor, { fileName: file.name, data: Buffer.from(await file.arrayBuffer()), academicYearId: String(fd.get("academicYearId") ?? "") })).id;
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/imports/students/${id}`);
}

export async function commitRosterAction(_: RosterState, fd: FormData): Promise<RosterState> {
  const actor = await requireActor("student.import");
  const id = String(fd.get("batchId"));
  try {
    await commitRosterImport(db, actor, id);
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath("/", "layout");
  redirect(`/imports/students/${id}`);
}

export async function cancelRosterAction(_: RosterState, fd: FormData): Promise<RosterState> {
  const actor = await requireActor("student.import");
  const id = String(fd.get("batchId"));
  try {
    await cancelRosterImport(db, actor, id);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/imports/students/${id}`);
}
