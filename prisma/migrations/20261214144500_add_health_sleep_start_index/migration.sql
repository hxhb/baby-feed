-- Additive non-destructive index for cross-midnight sleep lookups (buildSleepAwareOrClause)
CREATE INDEX IF NOT EXISTS "HealthRecord_babyId_type_sleepStartTime_idx" ON "HealthRecord"("babyId", "type", "sleepStartTime");
