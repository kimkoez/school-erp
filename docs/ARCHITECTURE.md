# Architecture

**Shape:** modular monolith — one Next.js 16 (App Router, TypeScript) app that serves UI and server actions/route handlers, one PostgreSQL 16 database, S3-compatible private object storage for slip images. Planned production: Docker Compose on one Ubuntu VPS (2 vCPU / 4 GB) behind Caddy (HTTPS), with a backup container. No Claude/AI service at runtime.

```
src/
  lib/            db client (Prisma + pg adapter), money (bigint kyat), dates (Asia/Yangon)
  modules/
    auth/         permission catalogue, default roles, requirePermission()
    audit/        append-only audit log writer
    accounting/   system account keys, postJournal(), reverseJournal()
    finance/      balances engine, fees (assessment/adjustments), payments, credits & refunds
    setup/        settings with confirmation flags, base reference data
    common/       DomainError, concurrency-safe document numbering
  generated/prisma  (generated client, not committed)
prisma/
  schema.prisma   full Phase 1 data model
  migrations/     init + ledger_guards (triggers, checks, partial unique index, pg_trgm)
tests/            unit + integration (real PostgreSQL)
```

**Service contract:** every finance service is `fn(tx, actor, input)`. The route/action opens one `db.$transaction`, so a payment confirm, allocation check, journal, receipt and audit row commit or roll back together. Services lock rows (`SELECT … FOR UPDATE`) on payments, assessments and students to make concurrent cashiers safe.

**Future modules** (admission, academics, HR/payroll, dorm, parent portal …) are added as new `src/modules/*` folders and tables. Payroll will post through `postJournal()` against the salary expense categories already split out.

**OCR (planned, phase E):** browser-side compression + Tesseract.js in the browser first; optional server worker with a bounded queue if needed. Per-provider templates/regex rules; results cached by (file hash, OCR version) in `ocr_extractions`. Never guesses: unreadable fields → null / "review required".
