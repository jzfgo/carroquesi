import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as AuthContext from '../contexts/AuthContext'
import { SignInScreen } from './SignInScreen'

vi.mock('../contexts/AuthContext', () => ({
  useAuth: vi.fn(),
}))

beforeEach(() => {
  vi.mocked(AuthContext.useAuth).mockReturnValue({
    user: null,
    getToken: vi.fn(),
    signIn: vi.fn(async () => undefined),
    signOut: vi.fn(),
    loading: false,
    isWaitlisted: false,
    recordReceiptConsent: vi.fn(),
    recordClassifyConsent: vi.fn(),
  })
})

describe('SignInScreen', () => {
  it('renders app name', () => {
    render(<SignInScreen />)
    expect(screen.getByLabelText(/carroquesí/i)).toBeInTheDocument()
  })

  it('renders Google sign-in button', () => {
    render(<SignInScreen />)
    expect(screen.getByRole('button', { name: /google/i })).toBeInTheDocument()
  })

  it('calls signIn when button is clicked', () => {
    const mockSignIn = vi.fn(async () => undefined)
    vi.mocked(AuthContext.useAuth).mockReturnValue({
      user: null,
      getToken: vi.fn(),
      signIn: mockSignIn,
      signOut: vi.fn(),
      loading: false,
      isWaitlisted: false,
      recordReceiptConsent: vi.fn(),
      recordClassifyConsent: vi.fn(),
    })
    render(<SignInScreen />)
    fireEvent.click(screen.getByRole('button', { name: /google/i }))
    expect(mockSignIn).toHaveBeenCalledOnce()
  })

  it('renders mascot image', () => {
    render(<SignInScreen />)
    expect(screen.getByRole('img', { name: /mascota/i })).toBeInTheDocument()
  })
})
