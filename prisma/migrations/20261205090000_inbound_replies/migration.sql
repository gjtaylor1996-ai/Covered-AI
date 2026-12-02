-- CreateEnum
CREATE TYPE "InboundOutcome" AS ENUM ('reply', 'opt_out', 'auto_reply', 'unmatched', 'ignored');

-- CreateTable
CREATE TABLE "inbound_replies" (
    "id" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "fromEmail" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "snippet" TEXT,
    "outcome" "InboundOutcome" NOT NULL,
    "source" TEXT,
    "contactId" TEXT,
    "forwardedAt" TIMESTAMP(3),
    "note" TEXT,

    CONSTRAINT "inbound_replies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inbound_replies_receivedAt_idx" ON "inbound_replies"("receivedAt");

