import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as AuthContext from '../contexts/AuthContext'
import * as FeatureFlagsContext from '../contexts/FeatureFlagsContext'
import * as usePWAInstallModule from '../hooks/usePWAInstall'
import { SettingsSheet } from './SettingsSheet'
import { ThemeManager } from './ThemeManager'

vi.mock('../contexts/AuthContext', () => ({ useAuth: vi.fn() }))
vi.mock('../contexts/FeatureFlagsContext', () => ({
  useFeatureFlags: vi.fn(),
}))
vi.mock('../lib/firebase', () => ({
  getFirebaseAuth: vi.fn(() => ({ currentUser: null })),
  getMessagingIfSupported: vi.fn(() => Promise.resolve(null)),
}))
vi.mock('../lib/api')
vi.mock('../hooks/usePWAInstall')

const mockGetToken = vi.fn(async () => 'token')
const mockSignOut = vi.fn(async () => undefined)

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  localStorage.removeItem('push-device-subscribed')
  localStorage.removeItem('cqs_theme')
  document.documentElement.classList.remove('theme-light', 'theme-dark')
  vi.mocked(AuthContext.useAuth).mockReturnValue({
    user: {
      id: 'u1',
      displayName: 'Alice',
      photoUrl: null,
      email: 'alice@example.com',
      features: [],
      receiptConsent: null,
      classifyConsent: null,
    },
    getToken: mockGetToken,
    signIn: vi.fn(),
    signOut: mockSignOut,
    loading: false,
    isWaitlisted: false,
    recordReceiptConsent: vi.fn(),
    recordClassifyConsent: vi.fn(),
  })
  vi.mocked(FeatureFlagsContext.useFeatureFlags).mockReturnValue({
    isEnabled: () => false,
  })
  vi.mocked(usePWAInstallModule.usePWAInstall).mockReturnValue({
    isInstallable: false,
    isInstalled: false,
    isIOS: false,
    promptInstall: vi.fn(async () => undefined),
  })
})

function renderSheet(
  overrides: Partial<Parameters<typeof SettingsSheet>[0]> = {},
) {
  const handlers = {
    onFeedback: vi.fn(),
    onToast: vi.fn(),
    onClose: vi.fn(),
  }
  render(<SettingsSheet {...handlers} {...overrides} />)
  return handlers
}

function enablePushFlag() {
  vi.mocked(FeatureFlagsContext.useFeatureFlags).mockReturnValue({
    isEnabled: (flag: string) => flag === 'push_notifications',
  })
}

describe('SettingsSheet — identity and footer', () => {
  it('shows the identity header with name and email', () => {
    renderSheet()
    expect(screen.getByText('Alice')).toBeInTheDocument()
    expect(screen.getByText('alice@example.com')).toBeInTheDocument()
  })

  it('signs out from "Salir de la cuenta"', () => {
    renderSheet()
    fireEvent.click(screen.getByRole('button', { name: /salir de la cuenta/i }))
    expect(mockSignOut).toHaveBeenCalledOnce()
  })

  it('Escape dismisses the sheet', () => {
    const { onClose } = renderSheet()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledOnce()
  })
})

describe('SettingsSheet — Acerca de', () => {
  function openAbout() {
    const handlers = renderSheet()
    fireEvent.click(screen.getByRole('button', { name: 'Acerca de' }))
    return handlers
  }

  it('shows the app version', () => {
    openAbout()
    expect(
      screen.getByRole('dialog', { name: 'Acerca de' }),
    ).toBeInTheDocument()
    expect(screen.getByText(`v${__APP_VERSION__}`)).toBeInTheDocument()
  })

  it.each([
    ['Open Food Facts', 'https://openfoodfacts.org'],
    ['ODbL', 'https://opendatacommons.org/licenses/odbl/1-0/'],
    ['DbCL', 'https://opendatacommons.org/licenses/dbcl/1-0/'],
  ])('links %s', (name, href) => {
    openAbout()
    expect(screen.getByRole('link', { name })).toHaveAttribute('href', href)
  })

  it('goes back to the settings from its back button', () => {
    openAbout()
    fireEvent.click(screen.getByRole('button', { name: 'Ajustes' }))
    expect(screen.getByRole('dialog', { name: 'Ajustes' })).toBeInTheDocument()
  })

  it('Escape goes back to the settings instead of closing', () => {
    const { onClose } = openAbout()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: 'Ajustes' })).toBeInTheDocument()
    expect(onClose).not.toHaveBeenCalled()
  })
})

describe('SettingsSheet — Aspecto', () => {
  function renderWithThemeManager() {
    render(
      <ThemeManager>
        <SettingsSheet
          onFeedback={vi.fn()}
          onToast={vi.fn()}
          onClose={vi.fn()}
        />
      </ThemeManager>,
    )
  }

  it('renders the three options as radios, Sistema checked by default', () => {
    renderSheet()
    const group = screen.getByRole('radiogroup', { name: 'Aspecto' })
    expect(group).toBeInTheDocument()
    const radios = screen.getAllByRole('radio')
    expect(radios.map((r) => r.textContent)).toEqual([
      'Claro',
      'Oscuro',
      'Sistema',
    ])
    expect(screen.getByRole('radio', { name: 'Sistema' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByRole('radio', { name: 'Claro' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
  })

  it('is the first block, above the switches', () => {
    enablePushFlag()
    vi.stubGlobal('Notification', { permission: 'default' })
    renderSheet()
    const aspecto = screen.getByText('Aspecto', { selector: 'h3' })
    const notificaciones = screen.getByText(
      'Notificaciones en este dispositivo',
    )
    expect(
      aspecto.compareDocumentPosition(notificaciones) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
  })

  it('picking Claro persists the preference and applies the light class', () => {
    renderWithThemeManager()
    fireEvent.click(screen.getByRole('radio', { name: 'Claro' }))
    expect(localStorage.getItem('cqs_theme')).toBe('light')
    expect(document.documentElement.classList.contains('theme-light')).toBe(
      true,
    )
    expect(screen.getByRole('radio', { name: 'Claro' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  it('picking Oscuro persists the preference and applies the dark class', () => {
    renderWithThemeManager()
    fireEvent.click(screen.getByRole('radio', { name: 'Oscuro' }))
    expect(localStorage.getItem('cqs_theme')).toBe('dark')
    expect(document.documentElement.classList.contains('theme-dark')).toBe(true)
  })

  it('returning to Sistema clears the stored key and both classes', () => {
    renderWithThemeManager()
    fireEvent.click(screen.getByRole('radio', { name: 'Oscuro' }))
    fireEvent.click(screen.getByRole('radio', { name: 'Sistema' }))
    expect(localStorage.getItem('cqs_theme')).toBeNull()
    expect(document.documentElement.classList.contains('theme-dark')).toBe(
      false,
    )
    expect(document.documentElement.classList.contains('theme-light')).toBe(
      false,
    )
  })

  it('reopens with the stored preference selected', () => {
    localStorage.setItem('cqs_theme', 'dark')
    renderSheet()
    expect(screen.getByRole('radio', { name: 'Oscuro' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  it('arrow keys move selection and focus, wrapping at the ends', () => {
    renderSheet()
    const sistema = screen.getByRole('radio', { name: 'Sistema' })
    expect(sistema).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('radio', { name: 'Claro' })).toHaveAttribute(
      'tabindex',
      '-1',
    )

    sistema.focus()
    fireEvent.keyDown(sistema, { key: 'ArrowRight' })
    const claro = screen.getByRole('radio', { name: 'Claro' })
    expect(claro).toHaveAttribute('aria-checked', 'true')
    expect(claro).toHaveFocus()
    expect(localStorage.getItem('cqs_theme')).toBe('light')

    fireEvent.keyDown(claro, { key: 'ArrowLeft' })
    const sistemaAgain = screen.getByRole('radio', { name: 'Sistema' })
    expect(sistemaAgain).toHaveAttribute('aria-checked', 'true')
    expect(sistemaAgain).toHaveFocus()
    expect(localStorage.getItem('cqs_theme')).toBeNull()
  })
})

describe('SettingsSheet — Notificaciones', () => {
  it('hides the row when the push flag is disabled', () => {
    vi.stubGlobal('Notification', { permission: 'default' })
    renderSheet()
    expect(screen.queryByText('Notificaciones en este dispositivo')).toBeNull()
  })

  it('hides the row where push cannot work (non-iOS, no Notification API)', () => {
    enablePushFlag()
    renderSheet()
    expect(screen.queryByText('Notificaciones en este dispositivo')).toBeNull()
  })

  it('shows the row on an uninstalled iPhone even though push cannot work yet', () => {
    enablePushFlag()
    vi.mocked(usePWAInstallModule.usePWAInstall).mockReturnValue({
      isInstallable: false,
      isInstalled: false,
      isIOS: true,
      promptInstall: vi.fn(async () => undefined),
    })
    renderSheet()
    expect(
      screen.getByText('Notificaciones en este dispositivo'),
    ).toBeInTheDocument()
  })

  it('offers the switch, off, when permission has not been answered', () => {
    enablePushFlag()
    vi.stubGlobal('Notification', { permission: 'default' })
    renderSheet()
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    expect(
      screen.getByText('El sistema te lo preguntará una sola vez'),
    ).toBeInTheDocument()
  })

  it('shows the switch on when this device is subscribed', () => {
    enablePushFlag()
    vi.stubGlobal('Notification', { permission: 'granted' })
    localStorage.setItem('push-device-subscribed', '1')
    renderSheet()
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
    expect(
      screen.getByText('Cuando alguien añada o compre en tus listas'),
    ).toBeInTheDocument()
  })

  it('promises no re-prompt when permission is granted but this device is off', () => {
    enablePushFlag()
    vi.stubGlobal('Notification', { permission: 'granted' })
    renderSheet()
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
    expect(
      screen.getByText('Se vuelven a encender sin volver a preguntar'),
    ).toBeInTheDocument()
  })

  it('turning off unsubscribes this device and flips the switch', async () => {
    enablePushFlag()
    vi.stubGlobal('Notification', { permission: 'granted' })
    localStorage.setItem('push-device-subscribed', '1')
    renderSheet()
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() =>
      expect(screen.getByRole('switch')).toHaveAttribute(
        'aria-checked',
        'false',
      ),
    )
    expect(localStorage.getItem('push-device-subscribed')).toBeNull()
  })

  it('switches to the blocked message on a denial even though pushOn does not change', async () => {
    enablePushFlag()
    let permission = 'default'
    vi.stubGlobal('Notification', {
      get permission() {
        return permission
      },
      requestPermission: vi.fn(async () => {
        permission = 'denied'
        return 'denied'
      }),
    })
    renderSheet()
    fireEvent.click(screen.getByRole('switch'))
    expect(
      await screen.findByText('Bloqueadas por tu navegador'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('says so when enabling fails, and leaves the switch off', async () => {
    enablePushFlag()
    vi.stubGlobal('Notification', {
      permission: 'granted',
      requestPermission: vi.fn(async () => 'granted'),
    })
    const { onToast } = renderSheet()
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() =>
      expect(onToast).toHaveBeenCalledWith(
        'No se pudieron activar las notificaciones',
      ),
    )
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'false')
  })

  it('takes no second tap while it is enabling', async () => {
    enablePushFlag()
    let answer: (value: string) => void = () => undefined
    const requestPermission = vi.fn(
      () => new Promise<string>((resolve) => (answer = resolve)),
    )
    vi.stubGlobal('Notification', { permission: 'default', requestPermission })
    renderSheet()
    const toggle = screen.getByRole('switch')
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByText('Activando…')).toBeInTheDocument()
    fireEvent.click(toggle)
    expect(requestPermission).toHaveBeenCalledOnce()

    answer('default')
    await waitFor(() =>
      expect(toggle).toHaveAttribute('aria-disabled', 'false'),
    )
  })

  it('shows the blocked message instead of a dead switch when denied', () => {
    enablePushFlag()
    vi.stubGlobal('Notification', { permission: 'denied' })
    renderSheet()
    expect(screen.getByText('Bloqueadas por tu navegador')).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('«Cómo» expands the unblock instructions inline, and collapses them again', () => {
    enablePushFlag()
    vi.stubGlobal('Notification', { permission: 'denied' })
    renderSheet()
    expect(screen.queryByText(/ajustes de tu navegador/i)).toBeNull()

    const how = screen.getByRole('button', { name: 'Cómo' })
    expect(how).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(how)
    expect(how).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText(/ajustes de tu navegador/i)).toBeInTheDocument()

    fireEvent.click(how)
    expect(screen.queryByText(/ajustes de tu navegador/i)).toBeNull()
  })

  it('points an installed app at the device settings when denied', () => {
    enablePushFlag()
    vi.stubGlobal('Notification', { permission: 'denied' })
    vi.mocked(usePWAInstallModule.usePWAInstall).mockReturnValue({
      isInstallable: false,
      isInstalled: true,
      isIOS: false,
      promptInstall: vi.fn(async () => undefined),
    })
    renderSheet()
    expect(
      screen.getByText('Bloqueadas por tu dispositivo'),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Cómo' }))
    expect(screen.getByText(/ajustes de tu dispositivo/i)).toBeInTheDocument()
    expect(screen.queryByText(/navegador/i)).toBeNull()
  })

  it('on an uninstalled iPhone the row leads to the install row, no switch', () => {
    enablePushFlag()
    vi.mocked(usePWAInstallModule.usePWAInstall).mockReturnValue({
      isInstallable: false,
      isInstalled: false,
      isIOS: true,
      promptInstall: vi.fn(async () => undefined),
    })
    const scrollIntoView = vi.fn()
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView
    renderSheet()

    expect(
      screen.getByText(
        'En iPhone hay que instalar la app en la pantalla de inicio',
      ),
    ).toBeInTheDocument()
    expect(screen.queryByRole('switch')).toBeNull()
    expect(
      screen.getByText('Instalar en la pantalla de inicio'),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', {
        name: /notificaciones en este dispositivo/i,
      }),
    )
    expect(scrollIntoView).toHaveBeenCalledOnce()
    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'center',
    })
    expect(
      (scrollIntoView.mock.contexts[0] as HTMLElement).textContent,
    ).toContain('Instalar en la pantalla de inicio')
  })
})

describe('SettingsSheet — switches', () => {
  const blocks = () => document.querySelectorAll('.settings-sheet__block')

  it('groups the three switches in one block', () => {
    vi.mocked(FeatureFlagsContext.useFeatureFlags).mockReturnValue({
      isEnabled: () => true,
    })
    vi.stubGlobal('Notification', { permission: 'default' })
    renderSheet()
    const switches = screen.getAllByRole('switch')
    expect(switches).toHaveLength(3)
    for (const control of switches)
      expect(blocks()[1]).toContainElement(control)
    expect(blocks()).toHaveLength(3)
  })

  it('leaves no empty block when every switch is off', () => {
    renderSheet()
    expect(blocks()).toHaveLength(2)
  })
})

describe('SettingsSheet — La app', () => {
  it('offers install as an action when the browser can prompt', () => {
    const promptInstall = vi.fn(async () => undefined)
    vi.mocked(usePWAInstallModule.usePWAInstall).mockReturnValue({
      isInstallable: true,
      isInstalled: false,
      isIOS: false,
      promptInstall,
    })
    renderSheet()
    fireEvent.click(
      screen.getByRole('button', { name: /instalar en la pantalla/i }),
    )
    expect(promptInstall).toHaveBeenCalledOnce()
  })

  it('shows the manual instruction on iOS instead of a dead action', () => {
    vi.mocked(usePWAInstallModule.usePWAInstall).mockReturnValue({
      isInstallable: false,
      isInstalled: false,
      isIOS: true,
      promptInstall: vi.fn(async () => undefined),
    })
    renderSheet()
    expect(
      screen.getByText('Instalar en la pantalla de inicio'),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Compartir → Añadir a pantalla de inicio'),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /instalar en la pantalla/i }),
    ).toBeNull()
  })

  it('hides the install row once the app is installed', () => {
    vi.mocked(usePWAInstallModule.usePWAInstall).mockReturnValue({
      isInstallable: true,
      isInstalled: true,
      isIOS: false,
      promptInstall: vi.fn(async () => undefined),
    })
    renderSheet()
    expect(screen.queryByText('Instalar en la pantalla de inicio')).toBeNull()
  })

  it('hides the install row when there is nothing to offer', () => {
    renderSheet()
    expect(screen.queryByText('Instalar en la pantalla de inicio')).toBeNull()
  })

  it('"Contar algo al equipo" hands over to the feedback flow', () => {
    const { onFeedback } = renderSheet()
    fireEvent.click(
      screen.getByRole('button', { name: /contar algo al equipo/i }),
    )
    expect(onFeedback).toHaveBeenCalledOnce()
  })
})

describe('SettingsSheet — Escaneo de tickets', () => {
  function enableScanFlag() {
    vi.mocked(FeatureFlagsContext.useFeatureFlags).mockReturnValue({
      isEnabled: (flag: string) => flag === 'ai_receipt_scanning',
    })
  }

  function setConsent(
    consent: 'granted' | 'declined' | null,
    recordReceiptConsent = vi.fn(async () => undefined),
  ) {
    vi.mocked(AuthContext.useAuth).mockReturnValue({
      user: {
        id: 'u1',
        displayName: 'Alice',
        photoUrl: null,
        email: 'alice@example.com',
        features: [],
        receiptConsent: consent,
        classifyConsent: null,
      },
      getToken: mockGetToken,
      signIn: vi.fn(),
      signOut: mockSignOut,
      loading: false,
      isWaitlisted: false,
      recordReceiptConsent,
      recordClassifyConsent: vi.fn(),
    })
    return recordReceiptConsent
  }

  it('hides the row when receipt scanning is not enabled', () => {
    renderSheet()
    expect(screen.queryByText('Leer tickets con IA')).not.toBeInTheDocument()
  })

  it('shows the switch off when consent is undecided', () => {
    setConsent(null)
    enableScanFlag()
    renderSheet()
    expect(
      screen.getByRole('switch', { name: /leer tickets con ia/i }),
    ).toHaveAttribute('aria-checked', 'false')
  })

  it('shows the switch on when consent is granted', () => {
    setConsent('granted')
    enableScanFlag()
    renderSheet()
    expect(
      screen.getByRole('switch', { name: /leer tickets con ia/i }),
    ).toHaveAttribute('aria-checked', 'true')
  })

  it('declines immediately when turned off, without a disclosure', () => {
    const record = setConsent('granted')
    enableScanFlag()
    renderSheet()
    fireEvent.click(
      screen.getByRole('switch', { name: /leer tickets con ia/i }),
    )
    expect(record).toHaveBeenCalledWith('declined')
    expect(
      screen.queryByRole('button', { name: 'Activar escaneo' }),
    ).not.toBeInTheDocument()
  })

  it('shows the disclosure before granting from the toggle', () => {
    const record = setConsent(null)
    enableScanFlag()
    renderSheet()
    fireEvent.click(
      screen.getByRole('switch', { name: /leer tickets con ia/i }),
    )
    expect(record).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Activar escaneo' }))
    expect(record).toHaveBeenCalledWith('granted')
    expect(
      screen.queryByRole('button', { name: 'Activar escaneo' }),
    ).not.toBeInTheDocument()
  })
})

describe('SettingsSheet — Categorías de productos', () => {
  function enableClassifyFlag() {
    vi.mocked(FeatureFlagsContext.useFeatureFlags).mockReturnValue({
      isEnabled: (flag: string) => flag === 'ai_product_classification',
    })
  }

  function setConsent(
    consent: 'granted' | 'declined' | null,
    recordClassifyConsent = vi.fn(async () => undefined),
  ) {
    const recordReceiptConsent = vi.fn(async () => undefined)
    vi.mocked(AuthContext.useAuth).mockReturnValue({
      user: {
        id: 'u1',
        displayName: 'Alice',
        photoUrl: null,
        email: 'alice@example.com',
        features: [],
        receiptConsent: null,
        classifyConsent: consent,
      },
      getToken: mockGetToken,
      signIn: vi.fn(),
      signOut: mockSignOut,
      loading: false,
      isWaitlisted: false,
      recordReceiptConsent,
      recordClassifyConsent,
    })
    return { recordClassifyConsent, recordReceiptConsent }
  }

  const classifySwitch = () =>
    screen.getByRole('switch', { name: /clasificar productos con ia/i })

  it('hides the row when product classification is not enabled', () => {
    setConsent(null)
    renderSheet()
    expect(
      screen.queryByText('Clasificar productos con IA'),
    ).not.toBeInTheDocument()
  })

  it('shows the switch off when consent is undecided', () => {
    setConsent(null)
    enableClassifyFlag()
    renderSheet()
    expect(classifySwitch()).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByText('Leer tickets con IA')).not.toBeInTheDocument()
  })

  it('shows the switch on when consent is granted', () => {
    setConsent('granted')
    enableClassifyFlag()
    renderSheet()
    expect(classifySwitch()).toHaveAttribute('aria-checked', 'true')
  })

  it('declines immediately when turned off, without a disclosure', () => {
    const { recordClassifyConsent, recordReceiptConsent } =
      setConsent('granted')
    enableClassifyFlag()
    renderSheet()
    fireEvent.click(classifySwitch())
    expect(recordClassifyConsent).toHaveBeenCalledWith('declined')
    expect(recordReceiptConsent).not.toHaveBeenCalled()
    expect(
      screen.queryByRole('button', { name: 'Activar categorías' }),
    ).not.toBeInTheDocument()
  })

  it('shows the disclosure before granting from the toggle', () => {
    const { recordClassifyConsent, recordReceiptConsent } = setConsent(null)
    enableClassifyFlag()
    renderSheet()
    fireEvent.click(classifySwitch())
    expect(recordClassifyConsent).not.toHaveBeenCalled()
    expect(
      screen.getByRole('heading', { name: 'Categorías de productos' }),
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Activar categorías' }))
    expect(recordClassifyConsent).toHaveBeenCalledWith('granted')
    expect(recordReceiptConsent).not.toHaveBeenCalled()
    expect(classifySwitch()).toBeInTheDocument()
  })

  it('records a decline from the disclosure', () => {
    const { recordClassifyConsent } = setConsent(null)
    enableClassifyFlag()
    renderSheet()
    fireEvent.click(classifySwitch())
    fireEvent.click(screen.getByRole('button', { name: 'Ahora no' }))
    expect(recordClassifyConsent).toHaveBeenCalledWith('declined')
  })

  it('titles the disclosure and goes back to Ajustes on Escape without recording', () => {
    const { recordClassifyConsent } = setConsent(null)
    enableClassifyFlag()
    const { onClose } = renderSheet()
    fireEvent.click(classifySwitch())
    expect(
      screen.getByRole('dialog', { name: 'Categorías de productos' }),
    ).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: 'Ajustes' })).toBeInTheDocument()
    expect(recordClassifyConsent).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('opens each switch’s own disclosure', () => {
    setConsent(null)
    vi.mocked(FeatureFlagsContext.useFeatureFlags).mockReturnValue({
      isEnabled: () => true,
    })
    renderSheet()
    fireEvent.click(
      screen.getByRole('switch', { name: /leer tickets con ia/i }),
    )
    expect(
      screen.getByRole('dialog', { name: 'Escaneo de tickets' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Activar categorías' }),
    ).not.toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(classifySwitch())
    expect(
      screen.getByRole('button', { name: 'Activar categorías' }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'Activar escaneo' }),
    ).not.toBeInTheDocument()
  })

  it('toasts when the choice cannot be saved', async () => {
    setConsent(
      'granted',
      vi.fn(async () => {
        throw new Error('down')
      }),
    )
    enableClassifyFlag()
    const { onToast } = renderSheet()
    fireEvent.click(classifySwitch())
    await waitFor(() =>
      expect(onToast).toHaveBeenCalledWith(
        'No se pudo guardar tu preferencia. Inténtalo de nuevo.',
      ),
    )
  })
})
