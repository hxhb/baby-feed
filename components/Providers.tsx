'use client'

import type { Session } from 'next-auth'
import { SessionProvider } from 'next-auth/react'
import Navbar from './Navbar'
import { GrowthVisibility } from './GrowthVisibility'
import { CopyToastProvider } from './CopyToast'
import { RecordComposerProvider } from './RecordComposerProvider'

export function Providers({
  children,
  session,
  growthVisible = true,
}: {
  children: React.ReactNode
  session: Session | null
  growthVisible?: boolean
}) {
  return (
    <SessionProvider session={session}>
      <CopyToastProvider>
        <GrowthVisibility.Provider value={growthVisible}>
          <RecordComposerProvider>
            <Navbar />
            <main className="min-h-screen bg-surface-muted pb-safe-tabbar md:pb-0">
              {children}
            </main>
          </RecordComposerProvider>
        </GrowthVisibility.Provider>
      </CopyToastProvider>
    </SessionProvider>
  )
}
