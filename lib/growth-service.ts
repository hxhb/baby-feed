import type { Prisma } from '@/app/generated/prisma/client'
import { calendarAge, getBeijingDateStr, getBeijingTodayStr, monthAnchor } from './beijing-date.ts'
import { vaccinePlan } from './vaccine-plan.ts'
import { checkupSchedule } from './checkups.ts'
import { optionalPlan } from './optional-vaccines.ts'
import { vaccineAgenda } from './vaccine-agenda.ts'
import { familyAudit, familyAuditSelection } from './family-audit.ts'
import { growthBabyLabel } from './growth-event.ts'

type Database = Prisma.TransactionClient

export async function loadPlan(db: Database, babyId: string, asOf = new Date()) {
  const baby = await db.baby.findUniqueOrThrow({
    where: { id: babyId },
    select: {
      birthDate: true,
      vaccineChoices: { select: { product: true, preference: true } },
      vaccineOverrides: { select: { itemKey: true, date: true, reason: true } },
      growthLinks: { select: { itemKey: true, memo: { select: { id: true, babyId: true, title: true, scheduledAt: true, completed: true } } } },
      healthRecords: {
        where: { type: 'VACCINE' },
        select: {
          id: true, recordedAt: true, updatedAt: true, vaccineName: true, vaccineKind: true, vaccineProduct: true,
          vaccineManufacturer: true, vaccineDoseNumber: true, vaccineTotalDoses: true,
        },
      },
    },
  })
  const birth = getBeijingDateStr(baby.birthDate)
  const plan = vaccinePlan(birth, getBeijingTodayStr(asOf), baby.healthRecords, baby.vaccineOverrides, undefined, asOf)
  const links = baby.growthLinks.filter(link => link.memo.babyId === babyId).map(({ itemKey, memo }) => ({
    itemKey, ...memo, scheduledAt: memo.scheduledAt.toISOString(),
  }))
  const items = plan.items.map(item => ({
    ...item, memo: links.find(link => link.itemKey === item.itemKey) ?? null,
    displayMonth: calendarAge(plan.birth, item.date)?.months ?? item.month,
  }))
  const optional = optionalPlan(plan, baby.vaccineChoices ?? [])
  const optionalTargets = optional.flatMap(entry => {
    const targets = entry.evidence.map((fact, index) => ({
      itemKey: `optional:${entry.code}:${index + 1}`, fact: entry.ambiguous ? null : fact, title: `${entry.title} · 记录 ${index + 1}`,
    }))
    return [...targets, { itemKey: entry.bookingKey, title: `${entry.title} · 下次核对`, fact: null }].map(target => ({
      ...target, memo: links.find(link => link.itemKey === target.itemKey) ?? null,
    }))
  })
  return { ...plan, items, links, babyId, region: null, regionalIPV: false, optional, optionalTargets }
}

export async function growthReport(db: Database, babyId: string, userId: string, from?: number, months = 12, now = new Date()) {
  const [plan, membership, memos] = await Promise.all([
    loadPlan(db, babyId, now),
    db.babyMember.findUnique({ where: { babyId_userId: { babyId, userId } },
      select: { growthDue: true, growthBooking: true, role: true, checkupAlert: true, monthAlert: true, followupAlert: true } }),
    db.memo.findMany({ where: { babyId }, select: { id: true, title: true, content: true, scheduledAt: true, completed: true, updatedAt: true } }),
  ])
  const start = from ?? plan.age?.months ?? 0
  const groups = !plan.age ? [] : Array.from({ length: months }, (_, index) => {
    const month = start + index
    return { month, start: monthAnchor(plan.birth, month), keys: plan.items.filter(item => item.displayMonth === month).map(item => item.itemKey) }
  })
  return { ...plan, groups, membership, reminderAlias: growthBabyLabel(userId, babyId), agenda: vaccineAgenda(memos, plan.links) }
}

export type GrowthReport = Awaited<ReturnType<typeof growthReport>>

export async function checkupReport(db: Database, babyId: string, now = new Date()) {
  const baby = await db.baby.findUniqueOrThrow({
    where: { id: babyId },
    select: {
      birthDate: true,
      careProfile: { select: { dischargeDate: true, dueDate: true, premature: true } },
      ...familyAuditSelection,
      checkups: { select: { visitKey: true, date: true, updatedBy: true, updatedAt: true } },
      checkupResults: { select: { itemKey: true, date: true, pending: true, resultValue: true, unit: true, updatedBy: true, updatedAt: true } },
      visitNotes: { select: { visitKey: true, facility: true, questions: true, advice: true, followup: true, reviewedOn: true, updatedBy: true, updatedAt: true } },
      healthRecords: { where: { visitKey: { not: null } }, select: {
        visitKey: true, type: true, recordedAt: true, weight: true, height: true, headCircumference: true, updatedAt: true,
      } },
    },
  })
  const birth = getBeijingDateStr(baby.birthDate)
  const today = getBeijingTodayStr(now)
  const profile = baby.careProfile ?? { dischargeDate: null, dueDate: null, premature: false }
  const withAudit = familyAudit(baby)
  const nodes = calendarAge(birth, today)
    ? checkupSchedule(birth, profile.dischargeDate, baby.checkups.map(withAudit), baby.checkupResults.map(withAudit)) : []
  const readings = baby.healthRecords.map(row => ({ ...row, updatedAt: row.updatedAt.toISOString() }))
  return { babyId, birth, today, profile, profileRecorded: !!baby.careProfile, nodes, notes: baby.visitNotes.map(withAudit), readings }
}

export type CheckupReport = Awaited<ReturnType<typeof checkupReport>>

export async function reminderReport(db: Database, babyId: string, userId: string, now: Date) {
  const report = await growthReport(db, babyId, userId, undefined, 1, now)
  const checkups = report.membership?.checkupAlert ? (await checkupReport(db, babyId, now)).nodes : []
  const followups = report.membership?.followupAlert ? await db.visitNote.findMany({
    where: { babyId, followup: report.today, reviewedOn: null }, select: { visitKey: true, followup: true },
  }) : []
  return { ...report, checkups, followups }
}

export async function completeGrowthBookings(db: Database, babyId: string, asOf = new Date()) {
  if (!await db.growthMemoLink.findFirst({ where: { babyId }, select: { memoId: true } })) return
  const plan = await loadPlan(db, babyId, asOf)
  const covered = new Set([...plan.items, ...plan.optionalTargets].filter(item => item.fact).map(item => item.itemKey))
  const ids = [...new Set(plan.links.filter(link => !link.completed).map(link => link.id))]
    .filter(id => plan.links.every(link => link.id !== id || covered.has(link.itemKey)))
  if (ids.length) await db.memo.updateMany({
    where: { babyId, id: { in: ids }, completed: false }, data: { completed: true, completedAt: new Date() },
  })
}
