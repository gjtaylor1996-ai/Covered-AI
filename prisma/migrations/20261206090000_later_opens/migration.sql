-- AlterTable
ALTER TABLE "newsletter_recipients" ADD COLUMN     "laterOpenedAt" TIMESTAMP(3),
ADD COLUMN     "laterOpenCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "automation_sends" ADD COLUMN     "laterOpenedAt" TIMESTAMP(3),
ADD COLUMN     "laterOpenCount" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sequence_sends" ADD COLUMN     "laterOpenedAt" TIMESTAMP(3),
ADD COLUMN     "laterOpenCount" INTEGER NOT NULL DEFAULT 0;
