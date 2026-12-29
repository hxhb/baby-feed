export function isWriteVersion(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value
}

export function nextWriteVersion(previous?: Date | string | null) {
  const time = previous ? new Date(previous).getTime() : 0
  return new Date(Math.max(Date.now(), time + 1))
}

export async function assertCurrentVersion(readInTransaction: Promise<{ updatedAt: Date } | null>, expected: Date) {
  const current = await readInTransaction
  if (!current || current.updatedAt.getTime() !== expected.getTime()) throw new Error('RECORD_UPDATE_CONFLICT')
}
