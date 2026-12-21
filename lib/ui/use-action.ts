import { useEffect, useRef, useState } from 'react'

export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const locked = useRef(false)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])

  function reset() {
    setError('')
    setMessage('')
  }

  async function run(action: (isActive: () => boolean) => Promise<string | void>) {
    if (locked.current || !active.current) return
    locked.current = true
    setBusy(true)
    reset()
    try {
      const text = await action(() => active.current)
      if (active.current && text) setMessage(text)
    } catch (failure) {
      if (active.current) setError(failure instanceof Error ? failure.message : '操作失败，请稍后重试')
    } finally {
      locked.current = false
      if (active.current) setBusy(false)
    }
  }

  return { busy, error, message, run, reset }
}
