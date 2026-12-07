-- Ledger and finance integrity guards. These protect the books even if application code has a bug.

-- 1. Non-negative debit/credit, exactly one side per line.
ALTER TABLE journal_lines
  ADD CONSTRAINT journal_lines_one_side CHECK (
    debit >= 0 AND credit >= 0 AND ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0))
  );

-- 2. Every journal entry must balance at commit time (deferred constraint trigger).
CREATE OR REPLACE FUNCTION erp_check_entry_balanced() RETURNS trigger AS $$
DECLARE d BIGINT; c BIGINT; n INT;
BEGIN
  SELECT COALESCE(SUM(debit),0), COALESCE(SUM(credit),0), COUNT(*) INTO d, c, n
    FROM journal_lines WHERE "entryId" = NEW."entryId";
  IF n < 2 OR d <> c THEN
    RAISE EXCEPTION 'Journal entry % is unbalanced (debit %, credit %, lines %)', NEW."entryId", d, c, n
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER journal_lines_balanced
  AFTER INSERT ON journal_lines
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION erp_check_entry_balanced();

-- 3. Append-only tables: no UPDATE / DELETE.
CREATE OR REPLACE FUNCTION erp_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; use a reversing entry instead', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER journal_entries_immutable BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION erp_block_mutation();
CREATE TRIGGER journal_lines_immutable BEFORE UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION erp_block_mutation();
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION erp_block_mutation();

-- 4. No posting into a closed financial period.
CREATE OR REPLACE FUNCTION erp_check_period_open() RETURNS trigger AS $$
DECLARE st TEXT;
BEGIN
  SELECT status INTO st FROM financial_periods WHERE id = NEW."periodId";
  IF st IS DISTINCT FROM 'OPEN' THEN
    RAISE EXCEPTION 'Financial period is closed' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM financial_periods p WHERE p.id = NEW."periodId"
                 AND NEW."entryDate" BETWEEN p."startDate" AND p."endDate") THEN
    RAISE EXCEPTION 'Entry date % is outside its financial period', NEW."entryDate" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER journal_entries_period_open BEFORE INSERT ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION erp_check_period_open();

-- 5. Positive money where it must be positive.
ALTER TABLE payments ADD CONSTRAINT payments_total_positive CHECK ("totalAmount" > 0);
ALTER TABLE payment_tenders ADD CONSTRAINT payment_tenders_amount_positive CHECK (amount > 0);
ALTER TABLE payment_allocations ADD CONSTRAINT payment_allocations_amount_positive CHECK (amount > 0);
ALTER TABLE refunds ADD CONSTRAINT refunds_amount_positive CHECK (amount > 0);
ALTER TABLE expenses ADD CONSTRAINT expenses_amount_positive CHECK (amount > 0);
ALTER TABLE internal_transfers ADD CONSTRAINT transfers_amount_positive CHECK (amount > 0 AND fee >= 0);
ALTER TABLE internal_transfers ADD CONSTRAINT transfers_distinct_accounts CHECK ("fromAccountId" <> "toAccountId");
ALTER TABLE fee_schedule_rates ADD CONSTRAINT fee_rates_non_negative CHECK (amount >= 0);
ALTER TABLE credit_applications ADD CONSTRAINT credit_app_positive CHECK (amount > 0);

-- 6. One slip / transaction reference can back only one live payment, school-wide, per receiving account.
CREATE UNIQUE INDEX payment_tenders_ref_unique
  ON payment_tenders ("financialAccountId", "transactionRef")
  WHERE "transactionRef" IS NOT NULL AND "refActive";

-- 7. Fast fuzzy student search (Myanmar Unicode works with trigram on NFC text).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX students_search_trgm ON students USING gin ("searchText" gin_trgm_ops);
CREATE INDEX guardians_phone_trgm ON guardians USING gin (phone gin_trgm_ops);
