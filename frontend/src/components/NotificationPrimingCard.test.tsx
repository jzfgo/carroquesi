import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { PushInviteKind } from '../hooks/usePushInvite'
import { NotificationPrimingCard } from './NotificationPrimingCard'

function renderCard(kind: PushInviteKind) {
  const handlers = { onAccept: vi.fn(), onDismiss: vi.fn() }
  render(<NotificationPrimingCard kind={kind} leaving={false} {...handlers} />)
  return handlers
}

describe('NotificationPrimingCard', () => {
  it('asks a question with a no and a yes, in that order', () => {
    const { onAccept, onDismiss } = renderCard('ask')
    expect(screen.getByText('¿Activar notificaciones?')).toBeInTheDocument()
    const [no, yes] = screen.getAllByRole('button')
    expect(no).toHaveAccessibleName('Ahora no')
    expect(yes).toHaveAccessibleName('Activar notificaciones')

    fireEvent.click(yes)
    expect(onAccept).toHaveBeenCalledOnce()
    expect(onDismiss).not.toHaveBeenCalled()
    fireEvent.click(no)
    expect(onDismiss).toHaveBeenCalledOnce()
  })

  it('offers no buttons while it is enabling', () => {
    renderCard('enabling')
    expect(screen.getByRole('status')).toHaveTextContent(
      'Activando notificaciones…',
    )
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('explains the install on an iPhone and only offers to close', () => {
    const { onDismiss } = renderCard('install')
    expect(screen.getByText(/pantalla de inicio/)).toBeInTheDocument()
    expect(screen.queryByText('¿Activar notificaciones?')).toBeNull()
    fireEvent.click(screen.getByRole('button'))
    expect(onDismiss).toHaveBeenCalledOnce()
  })
})
