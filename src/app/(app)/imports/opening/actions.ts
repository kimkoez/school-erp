"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireActor } from "@/modules/auth/session";
import { DomainError } from "@/modules/common/errors";
import { previewOpeningImport, commitOpeningImport, cancelOpeningImport } from "@/modules/imports/opening-import";

export type ImportState = { error?: string };

function message(e: unknown): string {
  if (e instanceof DomainError) return e.message;
  throw e;
}

export async function uploadOpeningAction(_: ImportState, fd: FormData): Promise<ImportState> {
  const actor = await requireActor("student.import");
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "ဖိုင် ရွေးပါ" };
  let id: string;
  try {
    const batch = await previewOpeningImport(db, actor, {
      fileName: file.name,
      data: Buffer.from(await file.arrayBuffer()),
      academicYearId: String(fd.get("academicYearId") ?? ""),
      asOfDate: String(fd.get("asOfDate") ?? ""),
    });
    id = batch.id;
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/imports/opening/${id}`);
}

export async function commitOpeningAction(_: ImportState, fd: FormData): Promise<ImportState> {
  const actor = await requireActor("import.approve");
  const id = String(fd.get("batchId"));
  try {
    await commitOpeningImport(db, actor, id);
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath("/imports/opening");
  redirect(`/imports/opening/${id}`);
}

export async function cancelOpeningAction(_: ImportState, fd: FormData): Promise<ImportState> {
  const actor = await requireActor("student.import");
  const id = String(fd.get("batchId"));
  try {
    await cancelOpeningImport(db, actor, id);
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/imports/opening/${id}`);
}
