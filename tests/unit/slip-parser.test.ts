import { describe, it, expect } from "vitest";
import { parseSlipText } from "@/modules/evidence/slip-parser";

describe("KBZPay slip text parser", () => {
  it("reads a typical English KBZPay receipt", () => {
    const text = `Payment Successful
-50,000.00 Ks
Transaction Time 07/12/2026 14:30:12
Transaction No. 0100 3984 0212 3456 789
Transfer To Mann Winn (******4123)
Amount -50,000.00 Ks
Notes school fee`;
    expect(parseSlipText(text)).toEqual({ transactionRef: "0100398402123456789", amount: "50000", date: "2026-12-07", time: "14:30:12", receiverLast4: "4123" });
  });

  it("handles ID on the next line, month names, Myanmar digits and pm times", () => {
    const text = `Transfer Successful\nTransaction ID\n20261207000123456789\nDate 7 Dec 2026 2:05 PM\n၁,၂၀၀,၀၀၀ Ks`;
    expect(parseSlipText(text)).toMatchObject({ transactionRef: "20261207000123456789", amount: "1200000", date: "2026-12-07", time: "14:05" });
  });

  it("never guesses: unreadable fields stay null", () => {
    expect(parseSlipText("blurry nothing here 12")).toEqual({ transactionRef: null, amount: null, date: null, time: null, receiverLast4: null });
  });
});
