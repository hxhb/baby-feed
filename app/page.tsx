import Dashboard from '@/components/Dashboard'
import { getPreloadedDashboardData } from '@/lib/server-dashboard'

export default async function Home() {
  return <Dashboard {...await getPreloadedDashboardData()} />
}
