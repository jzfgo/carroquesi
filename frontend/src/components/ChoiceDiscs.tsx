import { Check, X } from 'lucide-react'
import './ChoiceDiscs.css'

interface Props {
  noLabel: string
  yesLabel: string
  onNo: () => void
  onYes: () => void
  chosen?: 'no' | 'yes'
}

export function ChoiceDiscs({ noLabel, yesLabel, onNo, onYes, chosen }: Props) {
  return (
    <span
      className={
        chosen ? `choice-discs choice-discs--chose-${chosen}` : 'choice-discs'
      }
      aria-hidden={chosen !== undefined}
    >
      <button
        type="button"
        className="choice-discs__disc choice-discs__disc--no"
        aria-label={noLabel}
        disabled={chosen !== undefined}
        onClick={onNo}
      >
        <X size={15} strokeWidth={2.4} aria-hidden />
      </button>
      <button
        type="button"
        className="choice-discs__disc choice-discs__disc--yes"
        aria-label={yesLabel}
        disabled={chosen !== undefined}
        onClick={onYes}
      >
        <Check size={15} strokeWidth={2.4} aria-hidden />
      </button>
    </span>
  )
}
