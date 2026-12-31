import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { getAnalyticsProvider } from '../lib/analytics'
import { googleAnalytics } from '../lib/analytics/google'
import { PrivacyScreen } from './PrivacyScreen'

vi.mock('../lib/analytics', () => ({ getAnalyticsProvider: vi.fn() }))
vi.mock('../lib/firebase', () => ({ getFirebaseApp: vi.fn() }))

const contact = { controller: 'Ana Pérez', email: 'privacidad@example.com' }

describe('PrivacyScreen', () => {
  it('names who answers for the data and how to reach them', () => {
    render(<PrivacyScreen contact={contact} />)

    expect(screen.getByText(/Ana Pérez/)).toBeInTheDocument()
    expect(
      screen.getAllByRole('link', { name: 'privacidad@example.com' })[0],
    ).toHaveAttribute('href', 'mailto:privacidad@example.com')
  })

  it('leaves analytics out when there is none', () => {
    render(<PrivacyScreen contact={contact} />)

    expect(screen.queryByText(/Analytics|medición/)).toBeNull()
    expect(
      screen.getByText(/las notificaciones y el acceso anticipado dependen/),
    ).toBeInTheDocument()
  })

  it('explains the analytics in use and how to withdraw', () => {
    vi.mocked(getAnalyticsProvider).mockReturnValue(googleAnalytics)
    render(<PrivacyScreen contact={contact} />)

    expect(screen.getByText(/Cambiar cookies/)).toHaveTextContent(
      'Google Analytics',
    )
    expect(
      screen.getByText(
        /las notificaciones, el acceso anticipado y la medición de visitas dependen/,
      ),
    ).toBeInTheDocument()
    expect(screen.getByText(/IA y medición de visitas/)).toBeInTheDocument()
  })
})
