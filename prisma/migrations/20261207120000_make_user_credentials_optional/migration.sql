-- WeChat-only accounts have no password and no email. The Prisma schema
-- already models both as optional, so rebuild the table to match.
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;

CREATE TABLE "new_User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT,
    "name" TEXT NOT NULL,
    "password" TEXT,
    "role" TEXT NOT NULL DEFAULT 'USER',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "passwordVersion" INTEGER NOT NULL DEFAULT 0,
    "activeBabyId" TEXT,
    "reminderSettings" TEXT,
    "quickRecordSettings" TEXT
);

INSERT INTO "new_User" (
    "id", "email", "name", "password", "role", "createdAt", "updatedAt",
    "passwordVersion", "activeBabyId", "reminderSettings", "quickRecordSettings"
)
SELECT
    "id", "email", "name", "password", "role", "createdAt", "updatedAt",
    "passwordVersion", "activeBabyId", "reminderSettings", "quickRecordSettings"
FROM "User";

DROP TABLE "User";
ALTER TABLE "new_User" RENAME TO "User";

CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
