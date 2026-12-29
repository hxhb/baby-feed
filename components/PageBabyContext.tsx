'use client'

import { createContext, useContext, useLayoutEffect, type Dispatch, type SetStateAction } from 'react'
import type { BabyOption } from './record-composer/record-types'

type PageBaby = { babyId: string }

export interface MembershipSnapshot {
  members: BabyOption[] | null
  revoked: ReadonlySet<string>
  sessionExpired: boolean
}

export function pageDenial(snapshot: MembershipSnapshot, babyId: string | null | undefined) {
  if (snapshot.sessionExpired) return 'session'
  if (!babyId) return undefined
  if (snapshot.revoked.has(babyId) || snapshot.members?.every(member => member.id !== babyId)) return 'baby'
  return undefined
}

export function missingMembers(snapshot: MembershipSnapshot, members: BabyOption[], pageId?: string) {
  const current = new Set(members.map(member => member.id))
  const previous = new Set(snapshot.members?.map(member => member.id))
  if (pageId) previous.add(pageId)
  return [...previous].filter(id => !current.has(id) && !snapshot.revoked.has(id))
}

export const PageBabyContext = createContext<{
  register: Dispatch<SetStateAction<PageBaby | null>>
  babyId: string | undefined
  snapshot: MembershipSnapshot
} | null>(null)

export function useCurrentPageBaby() {
  return useContext(PageBabyContext)?.babyId
}

export function usePageBabyContext(babyId: string | null | undefined) {
  const context = useContext(PageBabyContext)
  const register = context?.register
  useLayoutEffect(() => {
    if (!register) return
    const page = { babyId: babyId ?? '' }
    register(page)
    return () => register(current => current === page ? null : current)
  }, [babyId, register])
  return context ? pageDenial(context.snapshot, babyId) : undefined
}
