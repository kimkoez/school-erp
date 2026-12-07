# School ERP — project rules (read first)

Full requirements: `docs/MASTER_REQUIREMENTS.md` (Burmese, authoritative). Do not re-read it whole; open the section you need.
Status / where to resume: `docs/IMPLEMENTATION_STATUS.md`. Decisions: `docs/DECISIONS.md`. Finance rules: `docs/FINANCE_RULES.md`.

## Non-negotiable
- Report to the owner in **Burmese**. Code, identifiers, DB fields in English.
- Production must run with **no Claude / OpenAI / paid AI API**. Paid AI integrations only as optional, disabled-by-default.
- Money is **whole kyat in BIGINT**, handled as JS `bigint`. Never use JS `number`/float for amounts. Helpers: `src/lib/money.ts`.
- Business dates use **Asia/Yangon** (`src/lib/dates.ts`). Monthly cash = actual transaction date, not entry date.
- Every ledger change goes through `postJournal()` (`src/modules/accounting/posting.ts`). Journals, journal lines and audit logs are **append-only** (DB triggers). Fix mistakes with reversals / adjustments, never UPDATE/DELETE.
- Payment confirm + allocation + journal + receipt happen in **one DB transaction** (the caller's `tx`).
- Balances are **derived**, never stored-and-edited. One engine: `src/modules/finance/balances.ts`.
- Permission checks happen in services (`requirePermission`), not only in UI. Maker-checker: requester ≠ approver.
- Do not hardcode school name/domain/policy. Unconfirmed business rules live in `system_settings` with `confirmed=false` (`src/modules/setup/settings.ts`).
- Do not claim OCR provider support, bank API links, or legal/accounting compliance that has not been tested/confirmed.
- No demo seed in production. Never put personal data in storage keys or logs.

## Commands
- `pnpm test` (Vitest; integration tests use `TEST_DATABASE_URL`) · `pnpm typecheck` · `pnpm db:migrate` · `pnpm db:seed:base`
- Run focused tests for the task; full suite at milestones.
- Next.js 16 has breaking changes vs older versions: check `node_modules/next/dist/docs/` before writing app code.
