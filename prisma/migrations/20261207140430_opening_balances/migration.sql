-- CreateTable
CREATE TABLE "opening_balances" (
    "id" TEXT NOT NULL,
    "assessmentId" TEXT NOT NULL,
    "studentId" TEXT NOT NULL,
    "paidBefore" BIGINT NOT NULL,
    "creditBefore" BIGINT NOT NULL DEFAULT 0,
    "asOfDate" DATE NOT NULL,
    "oldReceiptRef" TEXT,
    "note" TEXT,
    "importBatchId" TEXT,
    "journalEntryId" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "opening_balances_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "opening_balances_assessmentId_key" ON "opening_balances"("assessmentId");

-- CreateIndex
CREATE UNIQUE INDEX "opening_balances_journalEntryId_key" ON "opening_balances"("journalEntryId");

-- CreateIndex
CREATE INDEX "opening_balances_studentId_idx" ON "opening_balances"("studentId");

-- AddForeignKey
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_assessmentId_fkey" FOREIGN KEY ("assessmentId") REFERENCES "student_fee_assessments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Opening balances are append-only like journals: corrections go through new adjustments, never UPDATE/DELETE.
ALTER TABLE "opening_balances" ADD CONSTRAINT "opening_balances_amounts_check" CHECK ("paidBefore" >= 0 AND "creditBefore" >= 0 AND ("paidBefore" + "creditBefore") > 0);
CREATE TRIGGER opening_balances_append_only BEFORE UPDATE OR DELETE ON "opening_balances"
  FOR EACH ROW EXECUTE FUNCTION erp_block_mutation();
