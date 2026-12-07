-- Family sharing: babies are owned through BabyMember rows instead of
-- the single Baby.createdBy column. Child tables now reference Baby(id) and
-- User(id) independently, so every member can read/write the same records.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "BabyMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "babyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'EDITOR',
    "relationLabel" TEXT,
    "invitedBy" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BabyMember_babyId_fkey" FOREIGN KEY ("babyId") REFERENCES "Baby" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BabyMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BabyMember_babyId_userId_key" ON "BabyMember"("babyId", "userId");
CREATE INDEX "BabyMember_userId_idx" ON "BabyMember"("userId");

CREATE TABLE "BabyInvite" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "babyId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'EDITOR',
    "expiresAt" DATETIME,
    "maxUses" INTEGER NOT NULL DEFAULT 0,
    "usedCount" INTEGER NOT NULL DEFAULT 0,
    "revokedAt" DATETIME,
    "createdBy" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BabyInvite_babyId_fkey" FOREIGN KEY ("babyId") REFERENCES "Baby" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BabyInvite_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "BabyInvite_code_key" ON "BabyInvite"("code");
CREATE INDEX "BabyInvite_babyId_idx" ON "BabyInvite"("babyId");

CREATE TABLE "AuthIdentity" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "appId" TEXT NOT NULL,
    "openId" TEXT NOT NULL,
    "unionId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "AuthIdentity_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AuthIdentity_provider_appId_openId_key" ON "AuthIdentity"("provider", "appId", "openId");
CREATE INDEX "AuthIdentity_userId_idx" ON "AuthIdentity"("userId");
CREATE INDEX "AuthIdentity_unionId_idx" ON "AuthIdentity"("unionId");

CREATE TABLE "RefreshToken" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "revokedAt" DATETIME,
    "lastUsedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");
CREATE INDEX "RefreshToken_userId_idx" ON "RefreshToken"("userId");

-- Existing babies keep their creator as OWNER.
INSERT INTO "BabyMember" ("id", "babyId", "userId", "role", "createdAt", "updatedAt")
SELECT 'bm_' || "id", "id", "createdBy", 'OWNER', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM "Baby";

DROP INDEX IF EXISTS "Baby_id_createdBy_key";

CREATE TABLE "new_FeedingRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "babyId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "leftBreastDuration" INTEGER,
    "rightBreastDuration" INTEGER,
    "breastMilkAmount" REAL,
    "formulaAmount" REAL,
    "solidFoodName" TEXT,
    "solidFoodAmount" TEXT,
    "adGiven" BOOLEAN,
    "startTime" DATETIME NOT NULL,
    "endTime" DATETIME,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "createdBy" TEXT,
    CONSTRAINT "FeedingRecord_babyId_fkey" FOREIGN KEY ("babyId") REFERENCES "Baby" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "FeedingRecord_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_FeedingRecord" ("id", "babyId", "type", "leftBreastDuration", "rightBreastDuration", "breastMilkAmount", "formulaAmount", "solidFoodName", "solidFoodAmount", "adGiven", "startTime", "endTime", "notes", "createdAt", "updatedAt", "createdBy")
SELECT "id", "babyId", "type", "leftBreastDuration", "rightBreastDuration", "breastMilkAmount", "formulaAmount", "solidFoodName", "solidFoodAmount", "adGiven", "startTime", "endTime", "notes", "createdAt", "updatedAt", "createdBy"
FROM "FeedingRecord" r
WHERE EXISTS (SELECT 1 FROM "Baby" b WHERE b."id" = r."babyId");
DROP TABLE "FeedingRecord";
ALTER TABLE "new_FeedingRecord" RENAME TO "FeedingRecord";
CREATE INDEX "FeedingRecord_babyId_startTime_idx" ON "FeedingRecord"("babyId", "startTime");
CREATE INDEX "FeedingRecord_createdBy_startTime_idx" ON "FeedingRecord"("createdBy", "startTime");

CREATE TABLE "new_HealthRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "babyId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "weight" REAL,
    "height" REAL,
    "temperature" REAL,
    "medicationName" TEXT,
    "medicationDose" TEXT,
    "vaccineName" TEXT,
    "vaccineManufacturer" TEXT,
    "vaccineDoseNumber" INTEGER,
    "vaccineTotalDoses" INTEGER,
    "diaperType" TEXT,
    "diaperStatus" TEXT,
    "adGiven" BOOLEAN,
    "vitaminDGiven" BOOLEAN,
    "customName" TEXT,
    "sleepStartTime" DATETIME,
    "sleepEndTime" DATETIME,
    "sleepQuality" TEXT,
    "recordedAt" DATETIME NOT NULL,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "createdBy" TEXT,
    CONSTRAINT "HealthRecord_babyId_fkey" FOREIGN KEY ("babyId") REFERENCES "Baby" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "HealthRecord_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_HealthRecord" ("id", "babyId", "type", "weight", "height", "temperature", "medicationName", "medicationDose", "vaccineName", "vaccineManufacturer", "vaccineDoseNumber", "vaccineTotalDoses", "diaperType", "diaperStatus", "adGiven", "vitaminDGiven", "customName", "sleepStartTime", "sleepEndTime", "sleepQuality", "recordedAt", "notes", "createdAt", "updatedAt", "createdBy")
SELECT "id", "babyId", "type", "weight", "height", "temperature", "medicationName", "medicationDose", "vaccineName", "vaccineManufacturer", "vaccineDoseNumber", "vaccineTotalDoses", "diaperType", "diaperStatus", "adGiven", "vitaminDGiven", "customName", "sleepStartTime", "sleepEndTime", "sleepQuality", "recordedAt", "notes", "createdAt", "updatedAt", "createdBy"
FROM "HealthRecord" r
WHERE EXISTS (SELECT 1 FROM "Baby" b WHERE b."id" = r."babyId");
DROP TABLE "HealthRecord";
ALTER TABLE "new_HealthRecord" RENAME TO "HealthRecord";
CREATE UNIQUE INDEX "HealthRecord_id_babyId_key" ON "HealthRecord"("id", "babyId");
CREATE INDEX "HealthRecord_babyId_recordedAt_idx" ON "HealthRecord"("babyId", "recordedAt");
CREATE INDEX "HealthRecord_babyId_type_recordedAt_idx" ON "HealthRecord"("babyId", "type", "recordedAt");
CREATE INDEX "HealthRecord_createdBy_recordedAt_idx" ON "HealthRecord"("createdBy", "recordedAt");

CREATE TABLE "new_Memo" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "babyId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT,
    "scheduledAt" DATETIME NOT NULL,
    "completed" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "createdBy" TEXT,
    CONSTRAINT "Memo_babyId_fkey" FOREIGN KEY ("babyId") REFERENCES "Baby" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Memo_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Memo" ("id", "babyId", "title", "content", "scheduledAt", "completed", "completedAt", "createdAt", "updatedAt", "createdBy")
SELECT "id", "babyId", "title", "content", "scheduledAt", "completed", "completedAt", "createdAt", "updatedAt", "createdBy"
FROM "Memo" r
WHERE EXISTS (SELECT 1 FROM "Baby" b WHERE b."id" = r."babyId");
DROP TABLE "Memo";
ALTER TABLE "new_Memo" RENAME TO "Memo";
CREATE INDEX "Memo_babyId_scheduledAt_idx" ON "Memo"("babyId", "scheduledAt");
CREATE INDEX "Memo_babyId_completed_scheduledAt_idx" ON "Memo"("babyId", "completed", "scheduledAt");

CREATE TABLE "new_ReminderRule" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "babyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "triggerType" TEXT NOT NULL,
    "triggerConfig" TEXT NOT NULL,
    "activeSchedule" TEXT,
    "advanceMinutes" INTEGER NOT NULL DEFAULT 0,
    "notifyTitle" TEXT NOT NULL,
    "notifyBody" TEXT,
    "sourceKey" TEXT,
    "startsAt" DATETIME,
    "expiresAt" DATETIME,
    "lastFiredAt" DATETIME,
    "nextCheckAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ReminderRule_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ReminderRule_babyId_fkey" FOREIGN KEY ("babyId") REFERENCES "Baby" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ReminderRule" ("id", "userId", "babyId", "name", "enabled", "triggerType", "triggerConfig", "activeSchedule", "advanceMinutes", "notifyTitle", "notifyBody", "sourceKey", "startsAt", "expiresAt", "lastFiredAt", "nextCheckAt", "createdAt", "updatedAt")
SELECT "id", "userId", "babyId", "name", "enabled", "triggerType", "triggerConfig", "activeSchedule", "advanceMinutes", "notifyTitle", "notifyBody", "sourceKey", "startsAt", "expiresAt", "lastFiredAt", "nextCheckAt", "createdAt", "updatedAt"
FROM "ReminderRule" r
WHERE EXISTS (SELECT 1 FROM "Baby" b WHERE b."id" = r."babyId");
DROP TABLE "ReminderRule";
ALTER TABLE "new_ReminderRule" RENAME TO "ReminderRule";
CREATE UNIQUE INDEX "ReminderRule_id_userId_key" ON "ReminderRule"("id", "userId");
CREATE UNIQUE INDEX "ReminderRule_babyId_sourceKey_key" ON "ReminderRule"("babyId", "sourceKey");
CREATE INDEX "ReminderRule_userId_enabled_idx" ON "ReminderRule"("userId", "enabled");
CREATE INDEX "ReminderRule_babyId_idx" ON "ReminderRule"("babyId");
CREATE INDEX "ReminderRule_enabled_nextCheckAt_idx" ON "ReminderRule"("enabled", "nextCheckAt");

CREATE TABLE "new_RssSubscription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "babyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "feedDays" INTEGER NOT NULL DEFAULT 14,
    "compareDays" INTEGER NOT NULL DEFAULT 7,
    "includeToday" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "RssSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "RssSubscription_babyId_fkey" FOREIGN KEY ("babyId") REFERENCES "Baby" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_RssSubscription" ("id", "userId", "babyId", "name", "tokenHash", "active", "feedDays", "compareDays", "includeToday", "createdAt", "updatedAt")
SELECT "id", "userId", "babyId", "name", "tokenHash", "active", "feedDays", "compareDays", "includeToday", "createdAt", "updatedAt"
FROM "RssSubscription" r
WHERE EXISTS (SELECT 1 FROM "Baby" b WHERE b."id" = r."babyId");
DROP TABLE "RssSubscription";
ALTER TABLE "new_RssSubscription" RENAME TO "RssSubscription";
CREATE UNIQUE INDEX "RssSubscription_tokenHash_key" ON "RssSubscription"("tokenHash");
CREATE INDEX "RssSubscription_userId_createdAt_idx" ON "RssSubscription"("userId", "createdAt");
CREATE INDEX "RssSubscription_babyId_idx" ON "RssSubscription"("babyId");

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

