# Decisions log

| ID | Date | Decision | Why |
|---|---|---|---|
| D-001 | 2026-12-07 | Modular monolith: one Next.js 16 app (App Router) with domain modules under `src/modules/*`; PostgreSQL 16; Prisma 7 (`prisma-client` generator + `@prisma/adapter-pg`). | Spec §4: small team, $30–40/month VPS, easy handover. No microservices. |
| D-002 | 2026-12-07 | Code lives in private repo `kimkoez/school-erp` (owner's choice). | Owner picked a dedicated repo. |
| D-003 | 2026-12-07 | Money = BIGINT whole kyat; JS `bigint` everywhere; percentages in basis points, rounded half-up to 1 kyat. | Exact arithmetic (spec §10). MMK has no practical sub-unit; 2^63 is far above any school total. |
| D-004 | 2026-12-07 | Double-entry GL with DB-enforced invariants: deferred constraint trigger (Σdebit = Σcredit per entry), append-only triggers on journals/audit, closed-period trigger, partial unique index on (receiving account, transaction ref) for live payments. | Books stay correct even if app code has a bug (spec §26, §34). |
| D-005 | 2026-12-07 | Assessment posting: Dr AR (student dimension) / Cr Deferred revenue per fee category. Revenue recognition (Dr Deferred / Cr Revenue) will be a monthly job over the academic year — policy pending school confirmation. | Spec §26: assessment ≠ income ≠ earned revenue. |
| D-006 | 2026-12-07 | Boarding fee stored as one `BOARDING_PACKAGE` line (includes tuition, spec §8 default) credited to "Deferred boarding package revenue". No tuition/dorm split is reported until the school sets `fees.boardingRevenueSplit`. | Spec §25: never present an estimated split as confirmed. |
| D-007 | 2026-12-07 | Payment = real money event; `payment_tenders` = how it arrived (method + receiving account + ref); `payment_allocations` = which student/assessment (or student credit when `assessmentId` is null). | Sibling payments and cash+bank splits without double counting (spec §11, §14). |
| D-008 | 2026-12-07 | Overpayment never over-allocates: allocation > outstanding is refused at confirm; the excess must be allocated to student credit (Student Advances liability). | Spec §10. |
| D-009 | 2026-12-07 | Fee refund (money already applied to fees) requires an approved fee reduction first; then Dr AR / Cr Cash. Credit refund: Dr Student Advances / Cr Cash. Reversal (wrong entry) = mirror journal + payment status REVERSED; slip ref is released for a correct re-entry. | Spec §29: refund ≠ reversal ≠ adjustment; no double deduction. |
| D-010 | 2026-12-07 | School receipt is created inside the confirm transaction with a frozen balance snapshot; reprint only bumps `printCount`. | Spec §19: reprint must show balances as at issue time. |
| D-011 | 2026-12-07 | Maker-checker on: payment confirm (setting, default on), fee adjustments, fee schedule activation, refunds. Super Admin has no finance-posting permissions. | Spec §33. |
| D-012 | 2026-12-07 | Auth: better-auth (email + password, DB sessions) — to be wired in the UI phase. | Maintained, self-hosted, no external service (spec §2). |
| D-013 | 2026-12-07 | Default financial year Apr–Mar and academic year Jun–Mar are **demo assumptions** only (setting not confirmed). | Spec §49. |
| D-014 | 2026-12-07 | Owner confirmed: boarding fee includes day tuition. | Owner answer. |
| D-015 | 2026-12-07 | Boarding package revenue split rule `grade_day_fee`: tuition = same-grade day fee, dormitory = remainder; discounts shrink both proportionally. Computed at reporting/recognition time (`src/modules/finance/boarding-split.ts`), not baked into the assessment journal, so a later rule change needs no ledger rewrite. Marked unconfirmed until owner reconfirms. | Owner direction; spec §25. |
