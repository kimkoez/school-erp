# Implementation status

_Last updated: 2026-12-07_

## Done (tested)
- Phase A (partial): project scaffold, full Phase 1 data model, DB integrity guards, permission catalogue + 7 default roles, audit log writer, settings with "confirmed" flags.
- Phase B (partial): fee schedule versioning with spec §8 rates, annual assessment (one per enrollment), special fee override, extra fee lines.
- Phase C (core): balance engine, chart of accounts, journal posting/reversal, discounts & scholarships (maker-checker), student credit, credit application.
- Phase D (core): flexible installments, sibling allocation, split tenders, idempotent create, school-wide duplicate reference check, confirm (single transaction), reject, reverse, receipt with frozen snapshot, reprint, credit refund, fee refund.

## Not started / next
1. Auth wiring (better-auth) + app shell (Myanmar default, language switcher, Noto Sans Myanmar) + users/roles admin.
2. Academic years, grades/sections UI; student & guardian registry + search; Excel/CSV import with preview, validation, error report, history; opening-balance migration.
3. Cashier screens: search → student finance profile → record payment → verification queue → receipt PDF/print.
4. Payment evidence upload (browser compression, S3/R2 adapter, signed URLs), OCR (Tesseract.js) + review screen, image-hash duplicates.
5. Expenses, other income, internal transfers, daily cash register, bank statement import & reconciliation, period closing, revenue recognition job.
6. Home & finance dashboards, reports (PDF/Excel), budget & forecast.
7. Demo data (1,500 students, consistent), E2E (Playwright), load test, Docker Compose, backup/restore scripts, Burmese user & deployment guides.

## Resume here
Start with item 1. Run `pnpm test` first to confirm a green baseline.
