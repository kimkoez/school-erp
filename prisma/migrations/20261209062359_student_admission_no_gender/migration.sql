-- CreateEnum
CREATE TYPE "Gender" AS ENUM ('MALE', 'FEMALE');

-- AlterTable
ALTER TABLE "students" ADD COLUMN     "admissionNo" TEXT,
ADD COLUMN     "gender" "Gender";

-- CreateIndex
CREATE INDEX "students_admissionNo_idx" ON "students"("admissionNo");
