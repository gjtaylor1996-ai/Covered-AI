-- CreateEnum
CREATE TYPE "ReferenceStatus" AS ENUM ('awaiting_referee', 'awaiting_review', 'approved', 'not_approved', 'withdrawn');

-- CreateEnum
CREATE TYPE "ReferenceAnswer" AS ENUM ('yes', 'mostly', 'no');

-- CreateTable
CREATE TABLE "worker_references" (
    "id" TEXT NOT NULL,
    "workerId" TEXT NOT NULL,
    "status" "ReferenceStatus" NOT NULL DEFAULT 'awaiting_referee',
    "refereeName" TEXT NOT NULL,
    "refereeEmail" TEXT,
    "refereePhone" TEXT,
    "businessName" TEXT NOT NULL,
    "workerRoleThere" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "deliveredBy" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "workedTogether" BOOLEAN,
    "reliability" "ReferenceAnswer",
    "refereeNote" TEXT,
    "refereeJobTitle" TEXT,
    "respondedAt" TIMESTAMP(3),
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "reviewReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "worker_references_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "worker_references_tokenHash_key" ON "worker_references"("tokenHash");

-- CreateIndex
CREATE INDEX "worker_references_workerId_idx" ON "worker_references"("workerId");

-- CreateIndex
CREATE INDEX "worker_references_status_idx" ON "worker_references"("status");

-- AddForeignKey
ALTER TABLE "worker_references" ADD CONSTRAINT "worker_references_workerId_fkey" FOREIGN KEY ("workerId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
