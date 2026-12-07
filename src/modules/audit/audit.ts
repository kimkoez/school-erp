import type { Tx } from "@/lib/db";
import type { Actor } from "@/modules/auth/permissions";

const SECRET_KEYS = /pass(word)?|token|secret|api[_-]?key|session/i;

function scrub(value: unknown): unknown {
  if (typeof value === "bigint") return value.toString();
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === "object" && !(value instanceof Date)) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, SECRET_KEYS.test(k) ? "[redacted]" : scrub(v)]),
    );
  }
  return value;
}

/** Append an audit record inside the same transaction as the change it describes. */
export async function audit(
  tx: Tx,
  actor: Actor,
  action: string,
  entityType: string,
  entityId: string,
  data: { before?: unknown; after?: unknown; reason?: string } = {},
): Promise<void> {
  await tx.auditLog.create({
    data: {
      actorId: actor.userId,
      action,
      entityType,
      entityId,
      before: data.before === undefined ? undefined : (scrub(data.before) as object),
      after: data.after === undefined ? undefined : (scrub(data.after) as object),
      reason: data.reason,
      ipAddress: actor.ip,
      userAgent: actor.userAgent,
    },
  });
}
