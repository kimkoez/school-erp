import type { Tx } from "@/lib/db";

/**
 * Gap-free, concurrency-safe document numbers (receipts, payments, journals).
 * Row lock on number_sequences serialises concurrent callers inside their transactions,
 * so two cashiers can never receive the same receipt number.
 */
export async function nextNumber(tx: Tx, key: string, prefix: string, width = 6): Promise<string> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO number_sequences (key, "nextValue") VALUES (${key}, 2)
    ON CONFLICT (key) DO UPDATE SET "nextValue" = number_sequences."nextValue" + 1
    RETURNING "nextValue" - 1 AS value`;
  return `${prefix}${String(rows[0].value).padStart(width, "0")}`;
}
