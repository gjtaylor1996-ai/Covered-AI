-- Venue's confirmation of the under-18 checklist, recorded on the shift.
ALTER TABLE "shifts" ADD COLUMN "under18ConfirmedAt" TIMESTAMP(3);
ALTER TABLE "shifts" ADD COLUMN "under18ConfirmedById" TEXT;
