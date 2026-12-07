# Test results

## 2026-12-07 (3rd) — `pnpm test`: 44 passed / 0 failed (7 files). `pnpm test:e2e` (Chrome): 9 passed / 0 failed (adds user management + forced password change).

## 2026-12-07 (2nd) — `pnpm test`: 40 passed / 0 failed (6 files). `pnpm test:e2e` (Chrome): 6 passed / 0 failed.
`pnpm build` OK, `pnpm lint` clean, `pnpm typecheck` clean.

## 2026-12-07 — `pnpm test` (Vitest 5, PostgreSQL 16 local)
35 passed, 0 failed (3 files). Includes boarding split tests (all grades, G10, proportional discount).

Spec §42 scenarios covered so far: 1 (all KG–G12 day/boarding rates), 2 (no double assessment), 3–4 (installments, balances), 5 (pending doesn't change balance), 6 (scholarship/discount), 7 (overpayment → credit), 8 (advance applied later), 9 (credit refund vs fee refund), 10 (reversal keeps records), 11 (duplicate slip school-wide), 12 (concurrent confirmations / receipt numbers), 13 (sibling split), 15 (Yangon timezone), 16 (actual transaction month), 17 (new fee version doesn't change old), 18 (unauthorised confirm refused), 20 (journals balance, DB-enforced), 21 (AR subledger = GL), 22 (cash GL = tenders), 25 (reprint creates no payment), 26 (closed period), 29 (no double deduction).

Not yet tested: 14, 19, 23, 24, 27, 28, 30–34 (features not built yet).
