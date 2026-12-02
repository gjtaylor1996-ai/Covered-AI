-- CreateEnum
CREATE TYPE "AutomationTrigger" AS ENUM ('venue_onboarding_incomplete', 'venue_no_shift_posted', 'venue_inactive', 'worker_onboarding_incomplete', 'worker_verification_incomplete', 'worker_payout_not_connected');

-- CreateEnum
CREATE TYPE "AutomationSendStatus" AS ENUM ('sent', 'failed', 'suppressed');

-- CreateTable
CREATE TABLE "email_templates" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "previewText" TEXT,
    "blocks" JSONB,
    "html" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "email_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automations" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "trigger" "AutomationTrigger" NOT NULL,
    "delayDays" INTEGER NOT NULL,
    "templateId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "enabledAt" TIMESTAMP(3),
    "lastRunAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_sends" (
    "id" TEXT NOT NULL,
    "automationId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "status" "AutomationSendStatus" NOT NULL,
    "tokenHash" TEXT,
    "links" JSONB,
    "resendId" TEXT,
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "firstOpenedAt" TIMESTAMP(3),
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "firstClickedAt" TIMESTAMP(3),
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "unsubscribedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_sends_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_clicks" (
    "id" TEXT NOT NULL,
    "sendId" TEXT NOT NULL,
    "linkIndex" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_clicks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "automation_sends_tokenHash_key" ON "automation_sends"("tokenHash");

-- CreateIndex
CREATE INDEX "automation_sends_sentAt_idx" ON "automation_sends"("sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "automation_sends_automationId_targetId_key" ON "automation_sends"("automationId", "targetId");

-- CreateIndex
CREATE INDEX "automation_clicks_sendId_idx" ON "automation_clicks"("sendId");

-- AddForeignKey
ALTER TABLE "automations" ADD CONSTRAINT "automations_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "email_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_sends" ADD CONSTRAINT "automation_sends_automationId_fkey" FOREIGN KEY ("automationId") REFERENCES "automations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_clicks" ADD CONSTRAINT "automation_clicks_sendId_fkey" FOREIGN KEY ("sendId") REFERENCES "automation_sends"("id") ON DELETE CASCADE ON UPDATE CASCADE;

