/*
  Warnings:

  - Added the required column `cashierId` to the `ReturnRequest` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "ReturnRequest" ADD COLUMN     "cashierId" UUID NOT NULL;

-- CreateIndex
CREATE INDEX "ReturnRequest_cashierId_createdAt_idx" ON "ReturnRequest"("cashierId", "createdAt");

-- AddForeignKey
ALTER TABLE "ReturnRequest" ADD CONSTRAINT "ReturnRequest_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
