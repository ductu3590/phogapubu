import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/field'
import { OTHER_REASON } from '@/lib/pos-bill-history'
import { cn } from '@/lib/utils'

/** Nút lý do bấm sẵn, tự thêm "Lý do khác" kèm ô gõ. Lý do sẽ gửi = resolveReason(choice, note). */
export function ReasonPicker({ reasons, choice, note, locked, onChoose, onNote, onEnter }: {
  reasons: readonly string[]
  choice: string | null
  note: string
  locked: boolean
  onChoose: (choice: string) => void
  onNote: (note: string) => void
  /** Bấm Enter trong ô gõ. */
  onEnter?: () => void
}) {
  return (
    <>
      <div role="group" aria-label="Lý do" className="flex flex-wrap gap-2">
        {[...reasons, OTHER_REASON].map((r) => (
          <Button
            key={r}
            aria-pressed={choice === r}
            disabled={locked}
            onClick={() => onChoose(r)}
            className={cn('md:min-h-11', choice === r && 'border-orange-600 bg-orange-50 font-bold text-orange-800 ring-1 ring-orange-600 hover:bg-orange-50')}
          >
            {r === OTHER_REASON ? `${r}…` : r}
          </Button>
        ))}
      </div>
      {choice === OTHER_REASON && (
        <Input
          autoFocus
          aria-label={OTHER_REASON}
          maxLength={200}
          value={note}
          disabled={locked}
          onChange={(e) => onNote(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') onEnter?.() }}
          className="mt-3"
        />
      )}
    </>
  )
}
