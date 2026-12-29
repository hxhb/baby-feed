import { prisma } from '@/lib/prisma'
import { getServerSession } from '@/lib/server-auth'
import { getBabiesForUser, type BabyRole } from '@/lib/baby-access'

export interface PreloadedBaby {
  id: string
  name: string
  birthDate: string
  gender: string
  createdAt: string
  role?: BabyRole
  relationLabel?: string | null
  memberCount?: number
  growthEnabled?: boolean
}

export interface PreloadedBabiesResult {
  babies: PreloadedBaby[]
  activeBabyId: string | null
}

export async function getPreloadedBabies(): Promise<PreloadedBabiesResult> {
  const session = await getServerSession()
  if (!session?.user?.id) {
    return { babies: [], activeBabyId: null }
  }

  const [user, babies] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { activeBabyId: true },
    }),
    getBabiesForUser(session.user.id),
  ])

  const normalizedBabies = babies.map((baby) => ({
    id: baby.id,
    name: baby.name,
    birthDate: baby.birthDate.toISOString(),
    gender: baby.gender,
    createdAt: baby.createdAt.toISOString(),
    role: baby.role,
    relationLabel: baby.relationLabel,
    memberCount: baby.memberCount,
    growthEnabled: baby.growthEnabled,
  }))
  const activeBabyId = normalizedBabies.some(baby => baby.id === user?.activeBabyId)
    ? user?.activeBabyId ?? null
    : null

  return {
    babies: normalizedBabies,
    activeBabyId,
  }
}

