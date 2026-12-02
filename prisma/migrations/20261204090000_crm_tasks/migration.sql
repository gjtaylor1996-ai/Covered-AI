-- CreateEnum
CREATE TYPE "CrmTaskKind" AS ENUM ('call', 'email', 'visit', 'other');

-- AlterEnum
ALTER TYPE "CrmActivityType" ADD VALUE 'task_done';

-- CreateTable
CREATE TABLE "crm_tasks" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" "CrmTaskKind" NOT NULL DEFAULT 'other',
    "dueAt" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "companyId" TEXT,
    "contactId" TEXT,
    "doneAt" TIMESTAMP(3),
    "doneById" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "crm_tasks_doneAt_dueAt_idx" ON "crm_tasks"("doneAt", "dueAt");

-- CreateIndex
CREATE INDEX "crm_tasks_companyId_idx" ON "crm_tasks"("companyId");

-- CreateIndex
CREATE INDEX "crm_tasks_contactId_idx" ON "crm_tasks"("contactId");

-- AddForeignKey
ALTER TABLE "crm_tasks" ADD CONSTRAINT "crm_tasks_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "crm_companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_tasks" ADD CONSTRAINT "crm_tasks_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "crm_contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

