export const familyAuditSelection = {
  createdBy: true,
  members: { select: { userId: true, relationLabel: true }, orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }] },
}

export function familyAudit(baby: { createdBy: string; members: { userId: string; relationLabel: string | null }[] }) {
  const labels = new Map(baby.members.map(({ userId, relationLabel }, index) =>
    [userId, relationLabel?.trim() || `家庭成员 ${index + 1}`] as const))
  return function withAudit<Row extends { updatedBy: string; updatedAt: Date }>({ updatedBy, updatedAt, ...row }: Row) {
    const updatedByLabel = labels.get(updatedBy) ?? (updatedBy === baby.createdBy ? '宝宝创建人' : '已离开成员')
    return { ...row, updatedByLabel, updatedAt: updatedAt.toISOString() }
  }
}
