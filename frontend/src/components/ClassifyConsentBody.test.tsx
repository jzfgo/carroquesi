import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ClassifyConsentBody } from './ClassifyConsentBody'

describe('ClassifyConsentBody', () => {
  it('discloses the AI, the members’ products and the transfer out of the EU', () => {
    render(<ClassifyConsentBody onDecision={vi.fn()} />)
    expect(screen.getByText(/IA de Google/i)).toBeInTheDocument()
    expect(screen.getByText(/fuera de la UE/i)).toBeInTheDocument()
    expect(screen.getByText(/los demás miembros/i)).toBeInTheDocument()
    expect(screen.getByText(/en Ajustes/i)).toBeInTheDocument()
  })

  it('reports a grant from "Activar categorías"', () => {
    const onDecision = vi.fn()
    render(<ClassifyConsentBody onDecision={onDecision} />)
    fireEvent.click(screen.getByRole('button', { name: 'Activar categorías' }))
    expect(onDecision).toHaveBeenCalledWith('granted')
  })

  it('reports a decline from "Ahora no"', () => {
    const onDecision = vi.fn()
    render(<ClassifyConsentBody onDecision={onDecision} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }))
    expect(onDecision).toHaveBeenCalledWith('declined')
  })
})
