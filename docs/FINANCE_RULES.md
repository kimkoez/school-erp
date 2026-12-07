# Finance rules (as implemented)

All amounts are whole kyat. "Live" payment = status CONFIRMED, PARTIALLY_REFUNDED or REFUNDED.

## Per-assessment balance (`getAssessmentBalance`)
- **Net fee** = base fee (tuition or boarding package) + extra fees − approved discounts/scholarships + approved increases
- **Net paid** = allocations of live payments + student credit applied − fee refunds paid
- **Outstanding** = net fee − net paid (negative = fees overpaid, refundable only through a fee refund)
- **Student credit** = advance allocations of live payments − credit applied − credit refunds paid
- Pending / draft / rejected / cancelled / reversed payments never affect balances or the ledger.
- **Overdue** (to build): only amounts past an agreed due date in `installment_schedules`. Outstanding without a due date is *not* overdue.

## Journal postings
| Event | Debit | Credit |
|---|---|---|
| Annual fee assessed | AR – students (student) | Deferred tuition / Deferred boarding package / Deferred other fees |
| Opening balance (paid before go-live, `opening_balances`) | Opening balance equity | AR – students (paid part), Student advances (prepaid part) — never cash |
| Payment confirmed → fees | Cash / Bank / Wallet GL of each receiving account | AR – students |
| Payment confirmed → credit | Cash / Bank / Wallet | Student advances (liability) |
| Credit applied to fees | Student advances | AR – students |
| Discount / scholarship approved | Deferred revenue (base category) | AR – students |
| Fee increase approved | AR – students | Deferred revenue |
| Credit refund | Student advances | Cash / Bank |
| Fee refund (after a fee reduction) | AR – students | Cash / Bank |
| Payment reversal | mirror of the original payment journal | |
| Revenue recognition (to build) | Deferred revenue | Tuition / Boarding / Other fee revenue |
| Expense paid (to build) | Expense or Accounts payable | Cash / Bank |
| Internal transfer (to build) | Destination account (+ bank charges) | Source account |

These are the spec §26 examples. The school's accountant must confirm them before production.

## Dates
- `transactionDate` = when money moved (drives monthly cash and posting date, in Asia/Yangon).
- `enteredAt`, `confirmedAt`, `postingDate` are stored separately. A Nov 30 transfer confirmed on Dec 2 posts to November if November is open; a closed period refuses it.

## Confirmed by the owner
| Rule | Decision | Date |
|---|---|---|
| Boarding fee includes day tuition | Yes. G10 boarding = 5,000,000 total; day fee is not added on top. | 2026-12-07 (Kim) |

## Pending confirmation by the school (spec §49) — demo defaults in use
| Rule | Demo default in system | Setting key |
|---|---|---|
| Academic year start/end | Jun 1 – Mar 31 — **owner will confirm** | `academic.yearDates` |
| Financial year | Apr 1 – Mar 31 — **owner will confirm** | `finance.fiscalYear` |
| Revenue recognition | Monthly over the academic year | `accounting.revenueRecognition` |
| Boarding package split (tuition vs dormitory revenue) | Tuition = day fee of the same grade, dormitory = the rest (owner direction 2026-12-07, **awaiting reconfirmation**). Discounts shrink both parts proportionally (assumption). | `fees.boardingRevenueSplit` |
| Shared cost allocation | None; shared costs shown separately | `expenses.sharedCostAllocation` |
| Refund policy for leavers | **Pending (owner: on hold)**. Refund amount decided by staff, previewed, approved | `refunds.policy` |
| Proration (mid-year join, day↔boarding change) | **Pending (owner: on hold)**. Done by approved adjustment | `fees.prorationPolicy` |
| Separate confirmer for payments | Required | `payments.requireSeparateConfirmer` |
| Payment approval threshold | None | `payments.approvalThreshold` |
| Original slip retention | 7 years | `evidence.retentionYears` |
| Discount / scholarship policy, staff permissions, opening balances, receiving accounts, real bank slip samples | Not yet provided | — |
