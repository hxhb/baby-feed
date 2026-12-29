ALTER TABLE "BabyMember" ADD COLUMN "followupAlert" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "HealthRecord" ADD COLUMN "visitKey" TEXT;
ALTER TABLE "HealthRecord" ADD COLUMN "headCircumference" REAL;
CREATE UNIQUE INDEX "HealthRecord_babyId_visitKey_type_key" ON "HealthRecord"("babyId","visitKey","type");
ALTER TABLE "CheckupItemResult" ADD COLUMN "resultValue" TEXT;
ALTER TABLE "CheckupItemResult" ADD COLUMN "unit" TEXT;
CREATE TABLE "VisitNote" (
  "babyId" TEXT NOT NULL REFERENCES "Baby"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "visitKey" TEXT NOT NULL, "questions" TEXT, "facility" TEXT, "advice" TEXT,
  "followup" TEXT, "reviewedOn" TEXT, "updatedAt" DATETIME NOT NULL, "updatedBy" TEXT NOT NULL,
  PRIMARY KEY ("babyId","visitKey")
);
CREATE TABLE "DevelopmentMilestone" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "babyId" TEXT NOT NULL REFERENCES "Baby"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "skill" TEXT NOT NULL, "date" TEXT NOT NULL, "description" TEXT NOT NULL,
  "updatedBy" TEXT NOT NULL, "updatedAt" DATETIME NOT NULL
);
CREATE INDEX "DevelopmentMilestone_babyId_date_idx" ON "DevelopmentMilestone"("babyId","date");
CREATE TABLE "VaccineChoice" (
  "babyId" TEXT NOT NULL REFERENCES "Baby"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "product" TEXT NOT NULL, "preference" TEXT NOT NULL,
  PRIMARY KEY ("babyId","product")
);
