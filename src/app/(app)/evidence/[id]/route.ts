import { db } from "@/lib/db";
import { getObject } from "@/lib/storage";
import { getActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";

/** Slip image, only for staff allowed to see payment evidence (spec §18). ?thumb=1 for the small copy. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const actor = await getActor();
  if (!actor) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const f = await db.storedFile.findUnique({ where: { id } });
  if (!f || f.purpose !== "payment_evidence") return new Response("Not found", { status: 404 });
  // The uploader may see their own fresh upload; everyone else needs payment.evidence.view.
  if (!can(actor, "payment.evidence.view") && f.uploadedBy !== actor.userId) return new Response("Forbidden", { status: 403 });
  const thumb = new URL(req.url).searchParams.get("thumb") === "1";
  const body = await getObject(thumb && f.thumbKey ? f.thumbKey : (f.optimizedKey ?? f.storageKey));
  return new Response(new Uint8Array(body), { headers: { "content-type": "image/webp", "cache-control": "private, max-age=3600", "x-content-type-options": "nosniff" } });
}
