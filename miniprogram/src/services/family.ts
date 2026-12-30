import { createFamilyClient } from '@shared/family-client'
import { familyCode, type Household } from '@shared/family'
import { apiRequest } from './api'
import { getSession, getSessionVersion, updateUser } from './storage'

export { currentBaby, familyCode, inviteAvailable, roleLabels } from '@shared/family'
export type { Household, Invite } from '@shared/family'

export const client = createFamilyClient(apiRequest)
export const {
  getProfile, updateProfile, createBaby, acceptInvite, loadFamily,
  createInvite, revokeInvite, editMember, removeMember,
} = client

export function invitationPath(code: string) {
  const valid = familyCode(code)
  return valid ? `/pages/join/index?code=${valid}` : '/pages/home/index'
}

export async function loadHousehold(): Promise<Household> {
  const version = getSessionVersion()
  const data = await client.loadHousehold()
  if (version !== getSessionVersion() || data.user.id !== getSession()?.user.id) {
    throw new Error('登录状态已变更，请刷新')
  }
  return data
}

export async function selectBaby(activeBabyId: string) {
  const version = getSessionVersion()
  const user = await client.selectBaby(activeBabyId)
  const session = getSession()
  if (version !== getSessionVersion() || !session || user.id !== session.user.id) {
    throw new Error('登录状态已变更，请刷新')
  }
  updateUser({ ...session.user, ...user }, version)
}
