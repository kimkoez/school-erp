import type { Tx } from "@/lib/db";
import { type Kyat, ZERO, sum } from "@/lib/money";
import { DomainError } from "@/modules/common/errors";
import { nextNumber } from "@/modules/common/sequence";
import type { Actor } from "@/modules/auth/permissions";
import type { SysKey } from "./accounts";

export interface LineInput {
  accountId?: string;
  systemKey?: SysKey;
  debit?: Kyat;
  credit?: Kyat;
  studentId?: string | null;
  costCenterId?: string | null;
  memo?: string;
}

export interface JournalInput {
  entryDate: Date; // UTC-midnight business date (Yangon)
  description: string;
  sourceType: string;
  sourceId?: string;
  lines: LineInput[];
  reversalOfId?: string;
}

async function resolveAccountId(tx: Tx, line: LineInput, cache: Map<string, string>): Promise<string> {
  if (line.accountId) return line.accountId;
  if (!line.systemKey) throw new DomainError("JOURNAL_ACCOUNT_MISSING", "Journal line has no account");
  const hit = cache.get(line.systemKey);
  if (hit) return hit;
  const acct = await tx.chartOfAccount.findUnique({ where: { systemKey: line.systemKey } });
  if (!acct) throw new DomainError("JOURNAL_ACCOUNT_MISSING", `System account ${line.systemKey} is not configured`);
  cache.set(line.systemKey, acct.id);
  return acct.id;
}

/**
 * The only way anything reaches the general ledger.
 * Validates: ≥2 lines, one-sided non-negative amounts, Σdebit = Σcredit, open period for the date.
 * The database re-checks balance (deferred trigger), immutability and closed periods.
 */
export async function postJournal(tx: Tx, actor: Actor, input: JournalInput): Promise<{ id: string; entryNo: string }> {
  const lines = input.lines.filter((l) => (l.debit ?? ZERO) !== ZERO || (l.credit ?? ZERO) !== ZERO);
  if (lines.length < 2) throw new DomainError("JOURNAL_TOO_FEW_LINES", "A journal entry needs at least two lines");
  for (const l of lines) {
    const d = l.debit ?? ZERO;
    const c = l.credit ?? ZERO;
    if (d < ZERO || c < ZERO || (d > ZERO && c > ZERO))
      throw new DomainError("JOURNAL_BAD_LINE", "Each line must be a positive debit or a positive credit");
  }
  const totalDebit = sum(lines.map((l) => l.debit ?? ZERO));
  const totalCredit = sum(lines.map((l) => l.credit ?? ZERO));
  if (totalDebit !== totalCredit)
    throw new DomainError("JOURNAL_UNBALANCED", `Debits ${totalDebit} ≠ credits ${totalCredit}`);

  const periodCode = input.entryDate.toISOString().slice(0, 7);
  const period = await tx.financialPeriod.findUnique({ where: { code: periodCode } });
  if (!period) throw new DomainError("PERIOD_MISSING", `No financial period ${periodCode}`);
  if (period.status !== "OPEN") throw new DomainError("PERIOD_CLOSED", `Financial period ${periodCode} is closed`);

  const cache = new Map<string, string>();
  const resolved = [];
  for (const l of lines) resolved.push({ ...l, accountId: await resolveAccountId(tx, l, cache) });

  const year = periodCode.slice(0, 4);
  const entryNo = await nextNumber(tx, `journal:${year}`, `JE${year}-`);
  const entry = await tx.journalEntry.create({
    data: {
      entryNo,
      entryDate: input.entryDate,
      periodId: period.id,
      description: input.description,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      reversalOfId: input.reversalOfId,
      createdBy: actor.userId,
      lines: {
        create: resolved.map((l) => ({
          accountId: l.accountId,
          debit: l.debit ?? ZERO,
          credit: l.credit ?? ZERO,
          studentId: l.studentId ?? null,
          costCenterId: l.costCenterId ?? null,
          memo: l.memo,
        })),
      },
    },
  });
  return { id: entry.id, entryNo };
}

/** Mirror-image entry. The original stays untouched (append-only ledger). */
export async function reverseJournal(
  tx: Tx,
  actor: Actor,
  entryId: string,
  entryDate: Date,
  description: string,
  sourceType: string,
  sourceId?: string,
) {
  const original = await tx.journalEntry.findUnique({ where: { id: entryId }, include: { lines: true, reversedBy: true } });
  if (!original) throw new DomainError("JOURNAL_NOT_FOUND", "Journal entry not found");
  if (original.reversedBy) throw new DomainError("JOURNAL_ALREADY_REVERSED", "Journal entry already reversed");
  return postJournal(tx, actor, {
    entryDate,
    description,
    sourceType,
    sourceId,
    reversalOfId: original.id,
    lines: original.lines.map((l) => ({
      accountId: l.accountId,
      debit: l.credit,
      credit: l.debit,
      studentId: l.studentId,
      costCenterId: l.costCenterId,
      memo: l.memo ?? undefined,
    })),
  });
}
