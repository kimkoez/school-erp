# Security (status: foundations in place; full review in phase H)

Implemented: server-side permission checks in every finance service; maker-checker; append-only ledger and audit log (DB triggers); secrets scrubbed from audit payloads; no secrets in repo (`.env*` ignored, `.env.example` only); storage keys designed to be opaque (no personal data).
Planned: better-auth sessions (httpOnly, secure cookies), login rate limiting, CSRF via server actions, short-lived signed URLs for slips, upload MIME sniffing and size limits, EXIF stripping, CSV/Excel formula-injection escaping, DB not exposed publicly, HTTPS via Caddy, encrypted off-site backups.
