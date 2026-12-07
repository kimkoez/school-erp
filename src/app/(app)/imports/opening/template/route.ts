import { getActor } from "@/modules/auth/session";
import { can } from "@/modules/auth/permissions";
import { buildOpeningTemplate } from "@/modules/imports/opening-import";

export async function GET() {
  const actor = await getActor();
  if (!actor || !(can(actor, "student.import") || can(actor, "import.approve"))) return new Response("Forbidden", { status: 403 });
  const body = await buildOpeningTemplate();
  return new Response(new Uint8Array(body), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="opening-balance-template.xlsx"',
      "cache-control": "no-store",
    },
  });
}
