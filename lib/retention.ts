/**
 * Bounded retention for ephemeral rows.
 *
 * Webhook events, their delivery attempts, and reminder execution logs grow
 * forever otherwise. They are history about how a notification was sent, not
 * the source of truth: feeding/health/memo records, babies, users, endpoints,
 * rules and RSS subscriptions are never touched here.
 */

import { prisma } from './prisma.ts'
import { logError } from './logger.ts'
import { getRetentionDays } from './retention-config.ts'

const BATCH_SIZE = 500
const MAX_BATCHES_PER_SWEEP = 20
const DEFAULT_MIN_INTERVAL_MS = 60 * 60 * 1000
const MAINTENANCE_INTERVAL_MS = 6 * 60 * 60 * 1000

/** Delivered/failed/cancelled events are settled; no retry can still need them. */
const TERMINAL_EVENT_STATUSES = ['DELIVERED', 'FAILED', 'CANCELLED'] as const
/** CLAIMED/RECOVERING executions may still be replayed, so they are kept. */
const TERMINAL_EXECUTION_STATUSES = ['DISPATCHED', 'FAILED', 'CANCELLED'] as const

export interface RetentionSummary {
  enabled: boolean
  retentionDays: number
  cutoff: string | null
  webhookEvents: number
  webhookDeliveries: number
  reminderExecutions: number
}

let lastRunAt = 0
let running = false
let maintenanceStarted = false

function emptySummary(retentionDays: number): RetentionSummary {
  return {
    enabled: retentionDays > 0,
    retentionDays,
    cutoff: null,
    webhookEvents: 0,
    webhookDeliveries: 0,
    reminderExecutions: 0,
  }
}

/**
 * Delete in bounded batches so a large backlog cannot hold a write lock for
 * long on the single-file SQLite database.
 */
async function deleteInBatches(
  findIds: (take: number) => Promise<{ id: string }[]>,
  deleteIds: (ids: string[]) => Promise<{ count: number }>,
): Promise<number> {
  let deleted = 0
  for (let batch = 0; batch < MAX_BATCHES_PER_SWEEP; batch++) {
    const rows = await findIds(BATCH_SIZE)
    if (rows.length === 0) break
    const result = await deleteIds(rows.map(row => row.id))
    deleted += result.count
    if (rows.length < BATCH_SIZE) break
  }
  return deleted
}

export async function pruneEphemeralData(options?: {
  retentionDays?: number
  now?: Date
}): Promise<RetentionSummary> {
  const retentionDays = options?.retentionDays ?? getRetentionDays()
  if (retentionDays <= 0) return emptySummary(retentionDays)

  const now = options?.now ?? new Date()
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000)
  const summary: RetentionSummary = {
    ...emptySummary(retentionDays),
    cutoff: cutoff.toISOString(),
  }

  // Count first: deleting an event cascades to its deliveries.
  const terminalEventWhere = {
    status: { in: [...TERMINAL_EVENT_STATUSES] },
    createdAt: { lt: cutoff },
  }
  summary.webhookDeliveries = await prisma.webhookDelivery.count({
    where: { event: terminalEventWhere },
  })

  summary.webhookEvents = await deleteInBatches(
    take => prisma.webhookEvent.findMany({
      where: terminalEventWhere,
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take,
    }),
    ids => prisma.webhookEvent.deleteMany({ where: { id: { in: ids } } }),
  )

  // Safety net for events stuck in a non-terminal state with no live delivery
  // left (for example a crash between event and delivery creation).
  summary.webhookEvents += await deleteInBatches(
    take => prisma.webhookEvent.findMany({
      where: {
        status: { in: ['PENDING', 'PROCESSING'] },
        createdAt: { lt: cutoff },
        deliveries: { none: { status: { in: ['PENDING', 'PROCESSING'] } } },
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take,
    }),
    ids => prisma.webhookEvent.deleteMany({ where: { id: { in: ids } } }),
  )

  summary.reminderExecutions = await deleteInBatches(
    take => prisma.reminderExecution.findMany({
      where: {
        status: { in: [...TERMINAL_EXECUTION_STATUSES] },
        createdAt: { lt: cutoff },
      },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
      take,
    }),
    ids => prisma.reminderExecution.deleteMany({ where: { id: { in: ids } } }),
  )

  const deletedSomething = summary.webhookEvents > 0
    || summary.webhookDeliveries > 0
    || summary.reminderExecutions > 0
  if (deletedSomething) {
    console.log(
      `[Retention] Pruned older than ${cutoff.toISOString()} — events=${summary.webhookEvents} deliveries=${summary.webhookDeliveries} reminderExecutions=${summary.reminderExecutions}`,
    )
  }

  return summary
}

/**
 * Run at most once per interval. The cron endpoint may be hit every minute;
 * pruning is idempotent but should not scan the tables that often.
 */
export async function maybePruneEphemeralData(options?: {
  minIntervalMs?: number
  retentionDays?: number
  now?: Date
}): Promise<RetentionSummary | null> {
  const now = options?.now ?? new Date()
  const minIntervalMs = options?.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS
  if (now.getTime() - lastRunAt < minIntervalMs) return null
  if (running) return null

  running = true
  try {
    lastRunAt = now.getTime()
    return await pruneEphemeralData({ retentionDays: options?.retentionDays, now })
  } finally {
    running = false
  }
}

/**
 * Keep pruning even when reminders are disabled and no external cron exists.
 * The first sweep waits a minute so startup is not blocked.
 */
export function startRetentionMaintenance(): void {
  if (maintenanceStarted) return
  maintenanceStarted = true

  const run = () => {
    void pruneEphemeralData().catch(error => logError('[Retention] Prune failed', error))
  }

  const firstSweep = setTimeout(run, 60_000)
  firstSweep.unref?.()

  const timer = setInterval(run, MAINTENANCE_INTERVAL_MS)
  timer.unref?.()
}

