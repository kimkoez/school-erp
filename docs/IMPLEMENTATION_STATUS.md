# Implementation status

_Last updated: 2026-12-07 (3rd update)_

## Done (tested)
- Phase A (partial): project scaffold, full Phase 1 data model, DB integrity guards, permission catalogue + 7 default roles, audit log writer, settings with "confirmed" flags.
- Phase B (partial): fee schedule versioning with spec §8 rates, annual assessment (one per enrollment), special fee override, extra fee lines.
- Phase C (core): balance engine, chart of accounts, journal posting/reversal, discounts & scholarships (maker-checker), student credit, credit application.
- Phase D (core): flexible installments, sibling allocation, split tenders, idempotent create, school-wide duplicate reference check, confirm (single transaction), reject, reverse, receipt with frozen snapshot, reprint, credit refund, fee refund.

- Auth: better-auth email+password, sign-up disabled, server-action login with brute-force limiter, 12h sessions, `pnpm admin:create` CLI. `requireActor()` loads permissions from DB for every page/action.
- App shell: Myanmar default + English switch (cookie), self-hosted Noto Sans Myanmar, sidebar shows only built modules the user may use.
- Students: create (with guardian, enrollment, optional fee assessment in one transaction), permanent auto IDs, search by ID / Myanmar or English name / parent name / phone in any format (pg_trgm), grade/type/year filters, server-side pagination, list balances from bulk engine (tested equal to per-assessment engine).
- Student finance profile: net fee, paid, outstanding, credit, paid %, discounts, provisional boarding split, guardian & siblings, payment history, adjustments.
- Home page: real counts and fee totals for the active academic year, plus a per-grade annual fee table (day / boarding / dormitory portion, students, expected / collected / outstanding; money columns need dashboard.finance or report.finance). No charts yet.
- Opening balance import (spec §7, Excel/CSV): template download, preview with row errors + CSV error report, maker-checker commit, guardian de-dup by phone, reconciliation check, history. UI `/imports/opening`.
- Counter payments: student page → Receive payment (Cash / KBZPay), instant receipt when allowed, confirmation queue + payment log `/payments`, receipt A4/compact print with print count `/receipts/[id]`, school details + receiving accounts + self-confirm rule `/settings/school`.
- KBZPay slip upload on the pay form: Tesseract OCR pre-fills amount / transaction no. / date, warns if receiver last-4 differs, blocks an already-used image and a reused transaction no.; images stored as WebP on local disk (`src/lib/storage.ts`), served auth-checked at `/evidence/[id]`; thumbnails in `/payments`. Tested on synthetic slips only.
- Monthly collections report `/reports/monthly` (by day, method, account, receiver; pending and reversed shown separately).
- Home dashboard: today / this month collections, pending confirmations, collection-rate bar, 6-month bars, cash vs KBZPay, latest payments, my tasks, quick actions, per-grade fee table with collected %.
- Staff tasks `/tasks`: assign (Super Admin / Owner / Principal), assignee starts/finishes, assigner cancels; audited.
- Shell scripts: `accounts:add`, `admin:reset-password`, `year:setup` (academic year + FY periods + spec fee schedule, maker-checker approved by a named user), `admin:add-role`.
- User management (Super Admin): add staff with roles and a one-time temporary password, change roles, deactivate/reactivate, issue new password. Forced own-password change at first login. Guards: no self role change/deactivation, last active Super Admin protected, sessions revoked on role/password changes; all audited.
- Deployment: Dockerfile (standalone, non-root), docker-compose (app, PostgreSQL 16, Caddy auto-HTTPS + security headers, nightly backup, tools), backup-now/restore scripts, Burmese VPS guide (docs/DEPLOYMENT.md). Verified locally end-to-end incl. restore; not yet on a real VPS.
- E2E (Playwright + Chrome): login, wrong password, create G10 boarding student, search by parent name/phone, language switch, cashier blocked from creating students.

## Not started / next
1. Custom roles/permission editor; school settings (name, logo, colors, receipt prefixes); academic years, grades/sections, fee schedule screens.
2. Remaining import work: column mapping for non-template files, per-payment historical import (if ever needed).
3. Tune slip OCR on real KBZPay slips from the school (ask owner for samples). Myanmar-digit slips not yet handled.
4. Evidence: S3/R2 storage adapter (local disk now), evidence on non-counter payments.
5. Expenses, other income, internal transfers, daily cash register, bank statement import & reconciliation, period closing, revenue recognition job.
6. More reports (PDF/Excel export, outstanding by grade/class), budget & forecast.
7. Demo data (1,500 students, consistent), E2E (Playwright), load test, Docker Compose, backup/restore scripts, Burmese user & deployment guides.

## Resume here
Waiting on owner: self-confirm rule (cash only / all / never), real KBZPay slip samples, AY/FY dates, refund policy. Then items 1–3. Run `pnpm test` first to confirm a green baseline.
