import { getAllowRegistration } from '@/lib/site-settings'
import LoginClient from './LoginClient'

export const dynamic = 'force-dynamic'

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string | string[] }> }) {
  const allowRegistration = await getAllowRegistration()

  const { callbackUrl } = await searchParams
  return <LoginClient allowRegistration={allowRegistration} callbackUrl={typeof callbackUrl === 'string' ? callbackUrl : undefined} />
}
