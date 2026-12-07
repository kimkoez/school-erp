-- AlterTable
ALTER TABLE "financial_accounts" ADD COLUMN     "defaultMethodId" TEXT;

-- AddForeignKey
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_defaultMethodId_fkey" FOREIGN KEY ("defaultMethodId") REFERENCES "payment_methods"("id") ON DELETE SET NULL ON UPDATE CASCADE;
