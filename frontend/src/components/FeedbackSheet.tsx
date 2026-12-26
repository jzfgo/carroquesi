import { useId, useMemo, useRef, useState } from 'react'
import type { FeedbackPayload } from '../lib/api'
import { ClearField } from './ClearField'
import './FeedbackSheet.css'
import { Sheet } from './Sheet'

interface Props {
  defaultEmail: string | null | undefined
  isSubmitting: boolean
  onSubmit: (payload: FeedbackPayload) => void
  onClose: () => void
}

export function FeedbackSheet({
  defaultEmail,
  isSubmitting,
  onSubmit,
  onClose,
}: Props) {
  const [message, setMessage] = useState('')
  const [email, setEmail] = useState(defaultEmail ?? '')
  const emailRef = useRef<HTMLInputElement>(null)
  const emailLabelId = useId()
  const trimmedMessage = useMemo(() => message.trim(), [message])
  const canSubmit = trimmedMessage.length > 0 && !isSubmitting

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!canSubmit) return
    const trimmedEmail = email.trim()
    onSubmit({
      message: trimmedMessage,
      email: trimmedEmail.length > 0 ? trimmedEmail : null,
      source: 'manual',
    })
  }

  return (
    <Sheet
      className="feedback-sheet"
      label="Enviar feedback"
      onClose={onClose}
      guard={message.trim() !== ''}
    >
      <form
        className="feedback-sheet__form modal-sheet__view"
        onSubmit={handleSubmit}
      >
        <div className="feedback-sheet__body modal-sheet__body">
          <h2 className="feedback-sheet__title">Enviar feedback</h2>
          <label className="feedback-sheet__field">
            <span>Mensaje</span>
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              rows={5}
              placeholder="Cuéntanos qué funciona, qué falla o qué mejorarías"
            />
          </label>
          <label className="feedback-sheet__field">
            <span id={emailLabelId}>Email opcional</span>
            <ClearField
              label="email"
              hasValue={email.length > 0}
              onClear={() => {
                setEmail('')
                emailRef.current?.focus()
              }}
            >
              <input
                ref={emailRef}
                aria-labelledby={emailLabelId}
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="tu@email.com"
              />
            </ClearField>
          </label>
        </div>
        <div className="feedback-sheet__actions modal-sheet__foot">
          <button
            type="submit"
            className="feedback-sheet__primary"
            disabled={!canSubmit}
          >
            {isSubmitting ? 'Enviando...' : 'Enviar'}
          </button>
        </div>
      </form>
    </Sheet>
  )
}
