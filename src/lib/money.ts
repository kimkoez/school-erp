/**
 * Money is whole Myanmar Kyat stored as BIGINT and handled as JS bigint end-to-end.
 * No floating point ever touches an amount (spec §10). See docs/DECISIONS.md D-003.
 */
export type Kyat = bigint;

export const ZERO: Kyat = BigInt(0);

export function kyat(value: number | string | bigint): Kyat {
  if (typeof value === "bigint") return value;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value)) throw new RangeError(`Amount must be a whole kyat value: ${value}`);
    return BigInt(value);
  }
  const cleaned = normalizeDigits(value).replace(/[,\s]/g, "").replace(/(ကျပ်|ks|mmk|kyats?)$/i, "");
  if (!/^-?\d+$/.test(cleaned)) throw new RangeError(`Not a whole kyat amount: "${value}"`);
  return BigInt(cleaned);
}

export function sum(values: Iterable<Kyat>): Kyat {
  let total = ZERO;
  for (const v of values) total += v;
  return total;
}

export const max = (a: Kyat, b: Kyat): Kyat => (a > b ? a : b);
export const min = (a: Kyat, b: Kyat): Kyat => (a < b ? a : b);

/**
 * Percentage of an amount in basis points (10000 = 100%), rounded half-up to whole kyat.
 * Rounding policy is documented in docs/FINANCE_RULES.md.
 */
export function percentOf(amount: Kyat, basisPoints: number): Kyat {
  if (!Number.isInteger(basisPoints) || basisPoints < 0 || basisPoints > 10000)
    throw new RangeError("basisPoints must be an integer 0..10000");
  const num = amount * BigInt(basisPoints);
  const q = num / BigInt(10000);
  const r = num % BigInt(10000);
  return r * BigInt(2) >= BigInt(10000) ? q + BigInt(1) : q;
}

const MY_DIGITS = "၀၁၂၃၄၅၆၇၈၉";
/** Convert Myanmar digits (၀-၉) to ASCII digits. */
export function normalizeDigits(text: string): string {
  return text.replace(/[၀-၉]/g, (d) => String(MY_DIGITS.indexOf(d)));
}

/** 1500000n -> "1,500,000" (optionally with Myanmar digits). */
export function formatKyat(amount: Kyat, opts: { myanmarDigits?: boolean; suffix?: boolean } = {}): string {
  const neg = amount < ZERO;
  const digits = (neg ? -amount : amount).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  let out = (neg ? "-" : "") + digits;
  if (opts.myanmarDigits) out = out.replace(/\d/g, (d) => MY_DIGITS[Number(d)]);
  return opts.suffix ? `${out} ကျပ်` : out;
}
