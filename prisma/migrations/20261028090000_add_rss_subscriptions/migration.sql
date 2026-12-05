CREATE TABLE "RssSubscription" (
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
    CONSTRAINT "RssSubscription_babyId_userId_fkey" FOREIGN KEY ("babyId", "userId") REFERENCES "Baby" ("id", "createdBy") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RssSubscription_tokenHash_key" ON "RssSubscription"("tokenHash");
CREATE INDEX "RssSubscription_userId_createdAt_idx" ON "RssSubscription"("userId", "createdAt");
CREATE INDEX "RssSubscription_babyId_idx" ON "RssSubscription"("babyId");
