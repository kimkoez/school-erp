/**
 * Read KBZPay (and similar wallet) slip text produced by OCR. Pure function, no guessing:
 * a field that cannot be read with confidence is null and the cashier types it.
 * Tuned on English-language KBZPay receipt layouts; real slips from the school should be added to tests.
 */
export interface SlipFields {
  transactionRef: string | null;
  amount: string | null; // whole kyat as a digit string
  date: string | null; // YYYY-MM-DD
  time: string | null; // HH:MM[:SS]
  receiverLast4: string | null;
}

const MONTHS: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };

function clean(text: string): string {
  return text
    .replace(/[၀-၉]/g, (d) => String("၀၁၂၃၄၅၆၇၈၉".indexOf(d)))
    .replace(/\r/g, "")
    .replace(/[|]/g, " ");
}

export function parseSlipText(raw: string): SlipFields {
  const text = clean(raw);
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  // Transaction number: labelled line first, else the next line after the label, else a lone long digit run.
  let transactionRef: string | null = null;
  const label = /trans(?:action|\.)?\s*(?:no|id|number|#)\.?|txn\s*(?:no|id)|ref(?:erence)?\s*(?:no|id)?\.?/i;
  for (let i = 0; i < lines.length && !transactionRef; i++) {
    if (!label.test(lines[i])) continue;
    const after = lines[i].replace(label, " ") + " " + (lines[i + 1] ?? "");
    const m = after.replace(/(\d)[ ](?=\d)/g, "$1").match(/\b(\d{10,30})\b/);
    if (m) transactionRef = m[1];
  }
  if (!transactionRef) {
    const runs = [...text.replace(/(\d) (?=\d{3,})/g, "$1").matchAll(/\b(\d{14,30})\b/g)].map((m) => m[1]);
    if (runs.length === 1) transactionRef = runs[0];
  }

  // Amount: numbers followed by Ks/MMK/Kyat; prefer the line labelled Amount; ignore fees of 0.
  let amount: string | null = null;
  const money = /(-?)\s*((?:\d{1,3}(?:[,.]\d{3})+|\d+)(?:\.\d{2})?)\s*(?:ks|mmk|kyats?|ကျပ်)\b/gi;
  const toKyat = (s: string) => {
    let v = s;
    if (/\.\d{2}$/.test(v)) v = v.slice(0, -3);
    v = v.replace(/[,.]/g, "");
    return /^\d+$/.test(v) && BigInt(v) > BigInt(0) ? BigInt(v).toString() : null;
  };
  const amountLine = lines.find((l) => /amount/i.test(l) && money.test(l));
  money.lastIndex = 0;
  if (amountLine) {
    const m = [...amountLine.matchAll(money)][0];
    if (m) amount = toKyat(m[2]);
  }
  if (!amount) {
    const all = [...text.matchAll(money)].map((m) => toKyat(m[2])).filter((x): x is string => !!x);
    const distinct = [...new Set(all)];
    if (distinct.length === 1) amount = distinct[0];
    else if (distinct.length > 1) amount = distinct.sort((a, b) => (BigInt(b) > BigInt(a) ? 1 : -1))[0];
  }

  // Date and time.
  let date: string | null = null;
  let m = text.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d{2})\b/);
  if (m) date = `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  if (!date && (m = text.match(/\b(20\d{2})[/.-](\d{1,2})[/.-](\d{1,2})\b/))) date = `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  if (!date && (m = text.match(/\b(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(20\d{2})\b/)) && MONTHS[m[2].toLowerCase()])
    date = `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}`;
  if (date) {
    const [y, mo, d] = date.split("-").map(Number);
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || y < 2020) date = null;
  }
  const t = text.match(/\b([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?\s*(am|pm)?\b/i);
  let time: string | null = null;
  if (t) {
    let h = Number(t[1]);
    if (t[4]?.toLowerCase() === "pm" && h < 12) h += 12;
    if (t[4]?.toLowerCase() === "am" && h === 12) h = 0;
    time = `${String(h).padStart(2, "0")}:${t[2]}${t[3] ? `:${t[3]}` : ""}`;
  }

  const r = text.match(/[*xX•]{3,}\s?(\d{4})\b/);
  return { transactionRef, amount, date, time, receiverLast4: r ? r[1] : null };
}
