# School ERP — Finance (Phase 1)

Self-hosted school ERP for a ~1,500-student private school in Myanmar. Phase 1: Home Dashboard + Finance Management.
Runs without any Claude/AI service. See `CLAUDE.md`, `docs/`.

## Local setup
```bash
cp .env.example .env            # fill in DB credentials
pnpm install                    # also generates the Prisma client
pnpm db:migrate                 # applies prisma/migrations to DATABASE_URL
pnpm db:seed:base               # roles, chart of accounts, fee categories, methods, grades
pnpm test                       # needs TEST_DATABASE_URL (a separate empty database)
pnpm dev
```
Requires Node 22+, pnpm 10, PostgreSQL 16 (the `pg_trgm` extension must be available).
