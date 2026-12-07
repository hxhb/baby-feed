/**
 * Retention window for ephemeral rows.
 *
 * Business data (babies, feeding/health records, memos, reminders, API keys)
 * is never pruned. Only delivery/execution history is bounded by this window.
 */

export const DEFAULT_EPHEMERAL_RETENTION_DAYS = 7
export const MAX_EPHEMERAL_RETENTION_DAYS = 3650

/**
 * Parse EPHEMERAL_RETENTION_DAYS.
 *
 * - unset / invalid: fall back to one week
 * - 0 (or negative): keep history forever
 * - above MAX: clamp, so a typo cannot pin history for decades
 */
export function parseRetentionDays(value: string | null | undefined): number {
  if (value === null || value === undefined || value.trim() === '') {
    return DEFAULT_EPHEMERAL_RETENTION_DAYS
  }

  const parsed = Number(value)
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    return DEFAULT_EPHEMERAL_RETENTION_DAYS
  }
  if (parsed <= 0) return 0
  return Math.min(parsed, MAX_EPHEMERAL_RETENTION_DAYS)
}

export function getRetentionDays(): number {
  return parseRetentionDays(process.env.EPHEMERAL_RETENTION_DAYS)
}
