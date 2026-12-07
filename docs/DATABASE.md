# Database

Schema: `prisma/schema.prisma` (comments explain each table). Integrity SQL: `prisma/migrations/*_ledger_guards/migration.sql`.

Key relationships
- `students` (permanent `studentNo`) 1–n `enrollments` (one per academic year: grade, section, DAY/BOARDING) 1–1 `student_fee_assessments` (unique per enrollment) 1–n `fee_assessment_lines`, `fee_adjustments`, `installment_schedules`.
- `fee_schedules` → `fee_schedule_versions` (DRAFT/ACTIVE/SUPERSEDED) → `fee_schedule_rates`. Assessments reference the version used.
- `payments` 1–n `payment_tenders` (method + `financial_accounts` + ref) and 1–n `payment_allocations` (student + assessment, or credit). 1–1 `receipts`.
- `financial_accounts` 1–1 `chart_of_accounts` (asset sub-account).
- `journal_entries` 1–n `journal_lines` (account, debit/credit, optional student and cost-center dimensions). AR and Student Advances lines always carry `studentId` → the student subledger is a filter on the GL, so they cannot drift apart.
- `financial_periods` (monthly, OPEN/CLOSED) — journals can only be inserted into OPEN periods.

DB-level guards
- Debit/credit one-sided and non-negative; entry balanced at commit (deferred constraint trigger).
- UPDATE/DELETE blocked on `journal_entries`, `journal_lines`, `audit_logs`.
- Positive amounts on payments, tenders, allocations, refunds, expenses, transfers.
- Unique live transaction reference per receiving account.
- `pg_trgm` GIN index on `students.searchText` and guardian phone for fast Myanmar/English search.
