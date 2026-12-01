-- CreateEnum
CREATE TYPE "NewsletterStatus" AS ENUM ('draft', 'sending', 'sent');

-- CreateEnum
CREATE TYPE "NewsletterRecipientStatus" AS ENUM ('queued', 'sending', 'sent', 'failed', 'suppressed', 'bounced');

-- CreateTable
CREATE TABLE "newsletter_campaigns" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "links" JSONB NOT NULL,
    "status" "NewsletterStatus" NOT NULL DEFAULT 'draft',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "firstSentAt" TIMESTAMP(3),

    CONSTRAINT "newsletter_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "newsletter_recipients" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "venueName" TEXT,
    "firstLine" TEXT,
    "hubspotContactId" TEXT,
    "status" "NewsletterRecipientStatus" NOT NULL DEFAULT 'queued',
    "tokenHash" TEXT,
    "resendId" TEXT,
    "error" TEXT,
    "sentAt" TIMESTAMP(3),
    "firstOpenedAt" TIMESTAMP(3),
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "firstClickedAt" TIMESTAMP(3),
    "clickCount" INTEGER NOT NULL DEFAULT 0,
    "unsubscribedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "newsletter_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "newsletter_clicks" (
    "id" TEXT NOT NULL,
    "recipientId" TEXT NOT NULL,
    "linkIndex" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "newsletter_clicks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_suppressions" (
    "email" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "campaignId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_suppressions_pkey" PRIMARY KEY ("email")
);

-- CreateIndex
CREATE UNIQUE INDEX "newsletter_recipients_tokenHash_key" ON "newsletter_recipients"("tokenHash");

-- CreateIndex
CREATE INDEX "newsletter_recipients_campaignId_status_idx" ON "newsletter_recipients"("campaignId", "status");

-- CreateIndex
CREATE INDEX "newsletter_recipients_sentAt_idx" ON "newsletter_recipients"("sentAt");

-- CreateIndex
CREATE UNIQUE INDEX "newsletter_recipients_campaignId_email_key" ON "newsletter_recipients"("campaignId", "email");

-- CreateIndex
CREATE INDEX "newsletter_clicks_recipientId_idx" ON "newsletter_clicks"("recipientId");

-- AddForeignKey
ALTER TABLE "newsletter_recipients" ADD CONSTRAINT "newsletter_recipients_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "newsletter_campaigns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "newsletter_clicks" ADD CONSTRAINT "newsletter_clicks_recipientId_fkey" FOREIGN KEY ("recipientId") REFERENCES "newsletter_recipients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

