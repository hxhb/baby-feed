ALTER TABLE "BabyMember" ADD COLUMN "checkupAlert" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BabyMember" ADD COLUMN "monthAlert" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE "CareProfile" (
  "babyId" TEXT NOT NULL PRIMARY KEY REFERENCES "Baby"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "dischargeDate" TEXT,
  "dueDate" TEXT,
  "premature" BOOLEAN NOT NULL DEFAULT false
);
CREATE TABLE "GrowthGuideState" (
  "memberId" TEXT NOT NULL REFERENCES "BabyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "guideKey" TEXT NOT NULL,
  "starred" BOOLEAN NOT NULL DEFAULT false,
  "read" BOOLEAN NOT NULL DEFAULT false,
  "deferred" BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY ("memberId", "guideKey")
);
CREATE TABLE "CheckupRecord" (
  "babyId" TEXT NOT NULL REFERENCES "Baby"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "visitKey" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "updatedBy" TEXT NOT NULL,
  "updatedAt" DATETIME NOT NULL,
  PRIMARY KEY ("babyId", "visitKey")
);
CREATE TABLE "CheckupItemResult" (
  "babyId" TEXT NOT NULL REFERENCES "Baby"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "itemKey" TEXT NOT NULL,
  "date" TEXT NOT NULL,
  "pending" BOOLEAN NOT NULL DEFAULT false,
  "updatedBy" TEXT NOT NULL,
  "updatedAt" DATETIME NOT NULL,
  PRIMARY KEY ("babyId", "itemKey")
);
