'use client'

import { useCopyToast } from '@/components/CopyToast'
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
  const baby = currentBaby(babies, activeId, 'first')
  return (
    <section className="bf-stack">
      <div className="bf-card">
        <h2 className="bf-heading">家庭共享{baby ? ` · ${baby.name}` : ''}</h2>
        <BabySelector babies={babies} selectedId={baby?.id} choose={choose} />
      </div>
      {baby && <FamilyPanel baby={baby} client={webFamily} onChanged={onChanged}
        copy={code => copyToClipboard(code, '邀请码已复制')} />}
      <JoinFamily client={webFamily} user={{ name }} onJoined={onJoined} />
    </section>
  )
}
