-- CreateEnum
CREATE TYPE "CrmKind" AS ENUM ('venue', 'education');

-- CreateEnum
CREATE TYPE "CrmStage" AS ENUM ('prospect', 'contacted', 'in_conversation', 'signed_up', 'onboarded', 'payment_started', 'first_shift_posted', 'first_shift_completed', 'partnered', 'not_a_fit');

-- CreateEnum
CREATE TYPE "CrmLegalForm" AS ENUM ('unknown', 'limited', 'sole_trader');

-- CreateEnum
CREATE TYPE "CrmActivityType" AS ENUM ('note', 'stage_change', 'replied', 'do_not_email', 'signup', 'imported');

-- CreateTable
CREATE TABLE "crm_companies" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "CrmKind" NOT NULL DEFAULT 'venue',
    "stage" "CrmStage" NOT NULL DEFAULT 'prospect',
    "legalForm" "CrmLegalForm" NOT NULL DEFAULT 'unknown',
    "domain" TEXT,
    "city" TEXT,
    "area" TEXT,
    "venueType" TEXT,
    "venueCategory" TEXT,
    "cuisine" TEXT,
    "firstLine" TEXT,
    "fitTier" TEXT,
    "rank" INTEGER,
    "eduType" TEXT,
    "eduProvision" TEXT,
    "eduConfirmed" TEXT,
    "eduRoute" TEXT,
    "description" TEXT,
    "venueId" TEXT,
    "hubspotId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "shiftsPosted" INTEGER NOT NULL DEFAULT 0,
    "shiftsCompleted" INTEGER NOT NULL DEFAULT 0,
    "signedUpAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_contacts" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "email" TEXT NOT NULL,
    "firstName" TEXT,
    "lastName" TEXT,
    "phone" TEXT,
    "jobTitle" TEXT,
    "hubspotId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "repliedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "crm_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_activities" (
    "id" TEXT NOT NULL,
    "companyId" TEXT,
    "contactId" TEXT,
    "type" "CrmActivityType" NOT NULL,
    "body" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "crm_lists" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "filter" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_lists_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "crm_companies_venueId_key" ON "crm_companies"("venueId");

-- CreateIndex
CREATE UNIQUE INDEX "crm_companies_hubspotId_key" ON "crm_companies"("hubspotId");

-- CreateIndex
CREATE INDEX "crm_companies_kind_stage_idx" ON "crm_companies"("kind", "stage");

-- CreateIndex
CREATE INDEX "crm_companies_name_idx" ON "crm_companies"("name");

-- CreateIndex
CREATE UNIQUE INDEX "crm_contacts_email_key" ON "crm_contacts"("email");

-- CreateIndex
CREATE UNIQUE INDEX "crm_contacts_hubspotId_key" ON "crm_contacts"("hubspotId");

-- CreateIndex
CREATE INDEX "crm_contacts_companyId_idx" ON "crm_contacts"("companyId");

-- CreateIndex
CREATE INDEX "crm_activities_companyId_createdAt_idx" ON "crm_activities"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "crm_activities_contactId_createdAt_idx" ON "crm_activities"("contactId", "createdAt");

-- AddForeignKey
ALTER TABLE "crm_contacts" ADD CONSTRAINT "crm_contacts_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "crm_companies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "crm_companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "crm_contacts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

