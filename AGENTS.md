# Baby Feed — Agent & Developer Guidelines

Follow these non-negotiable engineering constraints whenever modifying this repository. For full details and examples, read [`docs/DEVELOPMENT_STANDARDS.md`](docs/DEVELOPMENT_STANDARDS.md).

## Reuse requirements for every change
- **Before implementation**, describe the capability independently of the requested page or platform. Search the repository by behavior, data shape and call sites across Web, Mini Program and relevant server or automation consumers. Reuse, compose or extend an existing implementation before adding one. If none fits, explain what you checked and why.
- **During implementation**, share the highest cohesive unit with the same semantics, including complete workflows and React components where possible. Keep platform APIs in adapters. Give new code an explicit contract usable by another caller without copying logic, importing the original page or adding page-specific flags. See [design rules](docs/DEVELOPMENT_STANDARDS.md#reuse-design).
- **After implementation**, perform a separate [reuse review](docs/DEVELOPMENT_STANDARDS.md#reuse-review) of the final diff, new files and related callers before committing or reporting completion. Check both missed existing reuse and reusability of the additions. Fix findings, rerun affected checks and review again. Include the review evidence and any justified differences in the PR or handoff, including when no PR is opened. Passing tests alone does not complete this review.

## 1. Single Source of Truth (No Duplicate Calculations)
- **Beijing time primitives**: Always import from `lib/beijing-date.ts` (or its re-exports in `lib/api-helpers.ts`, `lib/time.ts`, `lib/rss-dates.ts`). Never hand-roll `+ 8 * 3600 * 1000` offsets or build date tables with `Date.now()` inside loops.
- **Daily & range metrics**: Put all feeding/health/sleep aggregation rules in `lib/daily-metrics.ts` (`summarizeDayMetrics`, `buildStatsRangeAggregation`, `isNightMilkFeeding`) and `lib/sleep-trend.ts`. Never duplicate counting loops in API routes, `lib/server-*.ts`, React components, or RSS helpers.
- **Stats SSR vs HTTP API**: `app/api/stats/route.ts` and `lib/server-stats.ts` must both delegate to `getBabyStatsReport` in `lib/stats-service.ts`.

## 2. Canonical Metric Semantics
- **Night feeding (`nightFeedingCount`)**: Beijing `22:00–06:00` milk feedings only (`BREAST_MILK`, `BREAST_MILK_BOTTLE`, `FORMULA`); exclude `SOLID_FOOD`.
- **Supplements**: Keep `adGiven` and `vitaminDGiven` independent; preserve compatibility with legacy `FeedingRecord.adGiven === true`.
- **Day-scoped health metrics**: Filter non-`SLEEP` health records strictly to `getBeijingDateStr(recordedAt) === dateStr` before aggregating; pick the latest positive weight/height/temperature by `recordedAt` timestamp (never depend on array sort order).
- **Sleep alignment**:
  - Primary user-facing totals match the App UI: **wake-up day** (`sleepCycleTrend`: last night's whole night sleep + today's naps) and **bedtime night** (`nightSleepTrend`).
  - Natural-day `00:00`-split totals (`/api/sleep-summary`, `/api/stats/day` base `sleepDurationMinutes`, `lastDays`) are for calendar-day reconciliation and backward compatibility only; never pair a full cross-midnight range (`21:10–06:50`) with a midnight-clipped duration (`410 min`).
  - Ignore dirty sleep records `> MAX_SLEEP_MINUTES` (24h) and ghost open sleeps superseded by a later completed sleep (`findActiveOngoingSleep`).

## 3. API, Auth & Database Safety
- Keep atomic REST endpoints orthogonal; prefer declarative opt-in query parameters (e.g. `stats/day?include=...`, `stats?includeHistory=false`) over bespoke batch endpoints, reusing atomic field shapes.
- Enforce `auth` → `enforceRateLimit` → input validation → `requireBabyAccess(userId, babyId, minimumRole)` (`VIEWER` / `EDITOR` / `OWNER`) → `validateSameOrigin` (for writes) + `noStoreHeaders`.
- Database migrations must be additive and non-destructive (e.g. `CREATE INDEX IF NOT EXISTS`, nullable columns). Never drop/alter legacy columns without an explicit data migration plan, and never hand-edit `app/generated/prisma/`.

## 4. Skill Sync & Security (`.agents/skills/baby-feed-assistant`)
- Whenever API fields, validation bounds, metric semantics, or access roles change, update `docs/HTTP_REQUESTS.md`, `SKILL.md`, `references/api.md`, affected scripts, and `scripts/tests/test_skill.py` together.
- Never commit, print, or copy API keys/credentials without confirmation; fail fast on missing `config.local` (never probe `dev.db` or `keyHash`).

## 5. Required Verification Before Finishing
- `npx prisma validate` (if `prisma/schema.prisma` changed)
- `npm test`
- `npx tsc --noEmit`
- `npm run lint` (0 warnings, 0 errors)
- `npm run build`, `npm --prefix miniprogram run typecheck` and `npm --prefix miniprogram run build:weapp` for shared client code, UI or platform adapter changes
- `bash .agents/skills/baby-feed-assistant/scripts/test-skill.sh` (if Skill or API contracts changed)
