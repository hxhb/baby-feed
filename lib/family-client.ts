import {
  currentBaby, familyCode, type Baby, type BabyInput, type Family,
  type Household, type Invite, type InviteRole, type Role, type User,
} from './family.ts'

export type RequestOptions = {
  onSuccessStatus?: (status: number) => void
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  data?: Record<string, unknown>
}
export type RequestJson = <T>(path: string, options?: RequestOptions) => Promise<T>
export type FamilyClient = ReturnType<typeof createFamilyClient>

export function createFamilyClient(request: RequestJson) {
  const getProfile = () => request<User>('/api/user/profile')
  const updateProfile = (data: { name: string } | { activeBabyId: string | null }) =>
    request<User>('/api/user/profile', { method: 'PUT', data })
  const listBabies = async () => {
    const babies = await request<Baby[]>('/api/babies')
    if (!Array.isArray(babies)) throw new Error('宝宝列表响应格式不正确')
    return babies
  }
  async function loadBabyChoices() {
    const [babies, profile] = await Promise.all([listBabies(), getProfile().catch(() => null)])
    return {
      babies: babies.map(({ id, name }) => ({ id, name })),
      defaultId: currentBaby(babies, profile?.activeBabyId, 'first')?.id ?? '',
    }
  }
  return {
    getProfile,
    updateProfile,
    listBabies,
    loadBabyChoices,
    async loadHousehold(): Promise<Household> {
      const [user, babies] = await Promise.all([getProfile(), listBabies()])
      if (!user?.id) throw new Error('家庭资料响应格式不正确')
      const current = currentBaby(babies, user.activeBabyId)
      return { user: { ...user, activeBabyId: current?.id ?? null }, babies, current }
    },
    async selectBaby(activeBabyId: string) {
      const user = await updateProfile({ activeBabyId })
      if (!user?.id || user.activeBabyId !== activeBabyId) throw new Error('切换失败，请刷新后重试')
      return user
    },
    async createBaby(input: BabyInput) {
      const baby = await request<{ id: string }>('/api/babies', { method: 'POST', data: input })
      if (!baby?.id) throw new Error('未收到宝宝资料，请返回首页核对后再试')
      return baby.id
    },
    updateBaby: (id: string, data: BabyInput) => request(`/api/babies/${id}`, { method: 'PUT', data }),
    deleteBaby: (id: string) => request(`/api/babies/${id}`, { method: 'DELETE' }),
    async acceptInvite(value: string) {
      const code = familyCode(value)
      if (!code) throw new Error('请输入 12 位家庭邀请码')
      const result = await request<{ babyId: string; name: string; alreadyMember: boolean; role: InviteRole | null }>(
        '/api/baby-invites/accept', { method: 'POST', data: { code } },
      )
      if (!result?.babyId) throw new Error('未收到家庭资料，请返回首页核对')
      return result
    },
    async loadFamily(babyId: string) {
      const family = await request<Family>(`/api/babies/${babyId}/members`)
      if (family?.babyId !== babyId || !Array.isArray(family.members) || !Array.isArray(family.invites)) {
        throw new Error('家庭成员响应格式不正确')
      }
      return family
    },
    createInvite: (babyId: string, role: InviteRole, expiresInDays: number) =>
      request<Invite>(`/api/babies/${babyId}/invites`, { method: 'POST', data: { role, expiresInDays } }),
    revokeInvite: (babyId: string, inviteId: string) =>
      request(`/api/babies/${babyId}/invites/${inviteId}`, { method: 'DELETE' }),
    editMember: (babyId: string, userId: string, data: { role?: Role; relationLabel?: string | null }) =>
      request(`/api/babies/${babyId}/members/${userId}`, { method: 'PATCH', data }),
    removeMember: (babyId: string, userId: string) =>
      request(`/api/babies/${babyId}/members/${userId}`, { method: 'DELETE' }),
  }
}
