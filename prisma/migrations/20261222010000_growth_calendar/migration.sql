ALTER TABLE "Baby" ADD COLUMN "vaccineRegion" TEXT;
ALTER TABLE "BabyMember" ADD COLUMN "growthDue" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BabyMember" ADD COLUMN "growthBooking" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "HealthRecord" ADD COLUMN "vaccineProduct" TEXT;
ALTER TABLE "HealthRecord" ADD COLUMN "vaccineKind" TEXT;
ALTER TABLE "HealthRecord" ADD COLUMN "vaccineConfirmedBy" TEXT;
CREATE TABLE "GrowthMemoLink" (
  "babyId" TEXT NOT NULL REFERENCES "Baby"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "itemKey" TEXT NOT NULL,
  "memoId" TEXT NOT NULL REFERENCES "Memo"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  PRIMARY KEY ("babyId", "itemKey")
);
CREATE INDEX "GrowthMemoLink_memoId_idx" ON "GrowthMemoLink"("memoId");
CREATE TABLE "VaccineOverride" (
  "babyId" TEXT NOT NULL REFERENCES "Baby"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "itemKey" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "updatedBy" TEXT NOT NULL,
  "updatedAt" DATETIME NOT NULL,
  PRIMARY KEY ("babyId", "itemKey")
);
