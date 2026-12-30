import type { PropsWithChildren } from 'react'
import './app.scss'
import '@shared/ui/theme.css'
import '@shared/ui/shared.css'

export default function App({ children }: PropsWithChildren) {
  return children
}
