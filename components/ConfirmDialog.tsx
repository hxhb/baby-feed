'use client'

import { useEffect } from 'react'
import { AlertTriangle, CheckCircle2 } from 'lucide-react'

interface Props {
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'danger' | 'primary'
  loading?: boolean
  loadingLabel?: string
  errorMessage?: string
  onConfirm: () => void
  onCancel: () => void
}

export default function ConfirmDialog({
  title,
  message,
  confirmLabel = '确认',
  cancelLabel = '取消',
  variant = 'primary',
  loading = false,
  loadingLabel = '处理中...',
  errorMessage,
  onConfirm,
  onCancel,
}: Props) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !loading) {
        event.preventDefault()
        onCancel()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [loading, onCancel])

  const Icon = variant === 'danger' ? AlertTriangle : CheckCircle2
  const iconColor = variant === 'danger' ? 'text-red-500' : 'text-brand-500'
  const confirmClassName = variant === 'danger'
    ? 'bg-red-500 hover:bg-red-600 text-white'
    : 'gradient-primary text-white shadow-elevated'

  return (
    <div
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/50 px-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-message"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !loading) onCancel()
      }}
    >
      <div
        aria-busy={loading}
        className="w-full max-w-sm rounded-card border border-orange-50 bg-white p-5 shadow-elevated sm:p-6"
      >
        <div className="flex items-start gap-3 mb-4">
          <div className={`mt-0.5 ${iconColor}`}>
            <Icon size={22} aria-hidden="true" />
          </div>
          <div>
            <h3 id="confirm-dialog-title" className="text-lg font-bold text-foreground">{title}</h3>
            <p id="confirm-dialog-message" className="text-sm text-foreground-soft mt-1">{message}</p>
          </div>
        </div>
        {errorMessage ? (
          <p className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
            {errorMessage}
          </p>
        ) : null}
        <div className="flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="flex-1 py-2.5 px-4 bg-surface-sunken text-foreground-soft font-medium rounded-button hover:bg-surface-deep transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`flex-1 py-2.5 px-4 font-medium rounded-button transition active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 ${confirmClassName}`}
          >
            {loading ? loadingLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
