'use client'

import { useMemo } from 'react'
import { useSession } from 'next-auth/react'
import { useCopyToast } from '@/components/CopyToast'
import { notifyAccessFailure } from '@/components/record-composer/composer-context'
import { Users } from 'lucide-react'
import { currentBaby } from '@/lib/family'
import { webFamily } from '@/lib/web-family-client'
import { BabySelector } from '@/lib/ui/BabyHeader'
import { FamilyPanel } from '@/lib/ui/FamilyPanel'
import { JoinFamily } from '@/lib/ui/ProfileForms'

export interface ShareBaby {
  id: string
  name: string
}

interface Props {
  babies: ShareBaby[]
  activeId: string | null
  choose: (id: string) => void
  onChanged: () => void
  onJoined: (id: string) => Promise<void>
  name: string
}

export default function BabySharing({ babies, activeId, choose, onChanged, onJoined, name }: Props) {
  const { copyToClipboard } = useCopyToast()
  const { data: session } = useSession()
  const userId = session?.user?.id
  const client = useMemo(() => ({
    ...webFamily,
    async removeMember(babyId: string, memberId: string) {
      const result = await webFamily.removeMember(babyId, memberId)
      if (memberId === userId) {
        notifyAccessFailure({ status: 403 }, babyId)
      }
      return result
    },
  }), [userId])
  const baby = currentBaby(babies, activeId, 'first')
  return (
    <section className="bf-family rounded-xl border border-border-strong bg-surface-muted p-4 shadow-card">
      <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
        <Users size={18} className="text-brand-600" />家庭共享
      </h3>
      <p className="mt-1 text-[11px] text-foreground-muted">
        邀请家人共同记录同一个宝宝。所有者可管理成员与邀请码，其他成员按角色读写记录。
      </p>
      {!baby && <p className="mt-3 text-xs text-foreground-muted">先添加宝宝，才能邀请家人一起记录。</p>}
      <BabySelector babies={babies} selectedId={baby?.id} choose={choose} />
      {baby && <FamilyPanel baby={baby} client={client} onChanged={onChanged}
        copy={code => copyToClipboard(code, '邀请码已复制')} />}
      <JoinFamily client={webFamily} user={{ name }} onJoined={onJoined} />
    </section>
  )
}
