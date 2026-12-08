import { connection } from "next/server";
import { db } from "@/lib/db";
import { getSchoolLogo } from "@/modules/setup/logo";

/** School logo image (public: also shown on the login page). URL carries ?v=<fileId> so a new logo shows at once. */
export async function GET() {
  await connection(); // per request: never prerender at build time (no database then)
  const logo = await getSchoolLogo(db);
  if (!logo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(logo.data), {
    headers: { "content-type": "image/png", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" },
  });
}
