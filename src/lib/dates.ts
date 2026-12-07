/**
 * School timezone is Asia/Yangon (UTC+06:30, no DST). Timestamps are stored in UTC (timestamptz semantics);
 * "business dates" (posting date, report month) are computed in Yangon local time.
 */
export const SCHOOL_TZ = "Asia/Yangon";

const fmt = new Intl.DateTimeFormat("en-CA", { timeZone: SCHOOL_TZ, year: "numeric", month: "2-digit", day: "2-digit" });

/** Yangon calendar date of an instant, as "YYYY-MM-DD". */
export function yangonDateString(instant: Date): string {
  return fmt.format(instant);
}

/** Yangon calendar date of an instant as a Date at UTC midnight (the form Prisma uses for @db.Date). */
export function yangonDate(instant: Date): Date {
  return new Date(`${yangonDateString(instant)}T00:00:00.000Z`);
}

/** "YYYY-MM" period code for an instant in Yangon time. */
export function yangonPeriodCode(instant: Date): string {
  return yangonDateString(instant).slice(0, 7);
}

/** UTC instant range [start, end) covering a Yangon calendar month. */
export function yangonMonthRange(year: number, month: number): { start: Date; end: Date } {
  const pad = (n: number) => String(n).padStart(2, "0");
  const start = new Date(`${year}-${pad(month)}-01T00:00:00+06:30`);
  const ny = month === 12 ? year + 1 : year;
  const nm = month === 12 ? 1 : month + 1;
  const end = new Date(`${ny}-${pad(nm)}-01T00:00:00+06:30`);
  return { start, end };
}
