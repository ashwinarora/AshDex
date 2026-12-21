'use client'
import { useEffect, useRef, useState } from 'react'
import { IconCheck, IconPencil, IconX } from '@tabler/icons-react'
import { cn } from '@/lib/utils'
import { isPriceDraft } from '@/utils/orders/trigger'

/**
 * A table cell that shows a value with a pencil; clicking it swaps in an input.
 * Enter or ✓ submits, Escape or ✕ cancels. `onSubmit` resolves when the edit
 * has been sent (the row refreshes from the openOrders feed).
 */
const EditableOrderCell = ({
  display,
  initial,
  onSubmit,
  testId,
  disabled
}: {
  display: React.ReactNode
  initial: string
  /** Resolve `false` to keep the editor open (e.g. the edit was rejected). */
  onSubmit: (value: number) => Promise<boolean | void>
  testId: string
  disabled?: boolean
}) => {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(initial)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) inputRef.current?.select()
  }, [editing])

  if (!editing) {
    return (
      <span className="inline-flex items-center gap-1 justify-end">
        {display}
        {!disabled && (
          <button
            type="button"
            aria-label="Edit"
            data-testid={testId}
            className="text-white/50 hover:text-primary"
            onClick={() => {
              setDraft(initial)
              setEditing(true)
            }}
          >
            <IconPencil className="size-3" />
          </button>
        )}
      </span>
    )
  }

  const submit = async () => {
    const value = Number(draft)
    if (!(value > 0) || busy) return
    setBusy(true)
    try {
      const ok = await onSubmit(value)
      if (ok !== false) setEditing(false)
    } finally {
      setBusy(false)
    }
  }

  return (
    <span className="inline-flex items-center gap-1 justify-end">
      <input
        ref={inputRef}
        value={draft}
        inputMode="decimal"
        data-testid={`${testId}-input`}
        disabled={busy}
        onChange={(e) => {
          if (isPriceDraft(e.target.value)) setDraft(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit()
          if (e.key === 'Escape') setEditing(false)
        }}
        className={cn(
          'w-24 bg-background border border-white/20 rounded px-1 py-0.5 text-end text-xs text-white',
          busy && 'opacity-50'
        )}
      />
      <button type="button" aria-label="Save" onClick={submit} className="text-green">
        <IconCheck className="size-3" />
      </button>
      <button
        type="button"
        aria-label="Cancel edit"
        onClick={() => setEditing(false)}
        className="text-white/50"
      >
        <IconX className="size-3" />
      </button>
    </span>
  )
}

export default EditableOrderCell
