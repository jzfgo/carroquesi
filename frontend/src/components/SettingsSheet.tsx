import { ChevronRight } from 'lucide-react'
import { useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useFeatureFlags } from '../contexts/FeatureFlagsContext'
import { useEnablePush } from '../hooks/useEnablePush'
import { usePWAInstall } from '../hooks/usePWAInstall'
import type { Consent } from '../lib/cachedUser'
import { FLAGS } from '../lib/featureFlags'
import {
  canReceivePush,
  disablePush,
  isPushEnabled,
  permissionState,
} from '../lib/push'
import {
  getPreference,
  setPreference,
  type ThemePreference,
} from '../lib/theme'
import { AboutBody } from './AboutBody'
import { ClassifyConsentBody } from './ClassifyConsentBody'
import { ReceiptConsentBody } from './ReceiptConsentBody'
import './SettingsSheet.css'
import { Sheet, type SheetHandle } from './Sheet'

interface Props {
  onFeedback: () => void
  onToast: (message: string) => void
  onClose: () => void
}

type ConsentKind = 'receipt' | 'classify'

const CONSENT_LABELS: Record<ConsentKind, string> = {
  receipt: 'Escaneo de tickets',
  classify: 'Categorías de productos',
}

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
  { value: 'system', label: 'Sistema' },
]

export function SettingsSheet({ onFeedback, onToast, onClose }: Props) {
  const {
    user,
    getToken,
    signOut,
    recordReceiptConsent,
    recordClassifyConsent,
  } = useAuth()
  const { isEnabled } = useFeatureFlags()
  const { isInstallable, isInstalled, isIOS, promptInstall } = usePWAInstall()
  const sheetRef = useRef<SheetHandle>(null)

  const [themePref, setThemePref] = useState<ThemePreference>(() =>
    getPreference(),
  )
  const themeRefs = useRef<(HTMLButtonElement | null)[]>([])

  const selectTheme = (index: number) => {
    const { value } = THEME_OPTIONS[index]
    setThemePref(value)
    setPreference(value)
  }

  const onThemeKeyDown = (event: React.KeyboardEvent, index: number) => {
    let delta: number
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') delta = 1
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') delta = -1
    else return
    event.preventDefault()
    const next = (index + delta + THEME_OPTIONS.length) % THEME_OPTIONS.length
    selectTheme(next)
    themeRefs.current[next]?.focus()
  }

  const [pushOn, setPushOn] = useState(() => isPushEnabled())
  const [permission, setPermission] = useState(() => permissionState())
  const { enabling, enable } = useEnablePush(getToken, onToast)
  const [howOpen, setHowOpen] = useState(false)
  const installRowRef = useRef<HTMLElement | null>(null)
  const setInstallRowRef = (el: HTMLElement | null) => {
    installRowRef.current = el
  }

  const [aboutOpen, setAboutOpen] = useState(false)
  const [consentPrompt, setConsentPrompt] = useState<ConsentKind | null>(null)
  const consents: Record<ConsentKind, Consent> = {
    receipt: user?.receiptConsent ?? null,
    classify: user?.classifyConsent ?? null,
  }
  const recorders = {
    receipt: recordReceiptConsent,
    classify: recordClassifyConsent,
  }

  const writeConsent = (kind: ConsentKind, consent: 'granted' | 'declined') => {
    void recorders[kind](consent).catch(() => {
      onToast('No se pudo guardar tu preferencia. Inténtalo de nuevo.')
    })
  }

  const handleConsentToggle = (kind: ConsentKind) => {
    if (consents[kind] === 'granted') writeConsent(kind, 'declined')
    else setConsentPrompt(kind)
  }

  const handleConsentDecision = (consent: 'granted' | 'declined') => {
    if (consentPrompt) writeConsent(consentPrompt, consent)
    setConsentPrompt(null)
  }

  const showPush =
    isEnabled(FLAGS.PUSH_NOTIFICATIONS) &&
    (canReceivePush({ isIOS, isInstalled }) || (isIOS && !isInstalled))
  const pushBlocker = isInstalled ? 'tu dispositivo' : 'tu navegador'
  const showInstallRow = (isInstallable || isIOS) && !isInstalled
  const showReceiptScanning = isEnabled(FLAGS.AI_RECEIPT_SCANNING)
  const showClassify = isEnabled(FLAGS.AI_PRODUCT_CLASSIFICATION)
  const showSwitches = showPush || showReceiptScanning || showClassify

  return (
    <Sheet
      ref={sheetRef}
      className="settings-sheet"
      step={consentPrompt ? 'consent' : aboutOpen ? 'about' : 'main'}
      label={
        consentPrompt
          ? CONSENT_LABELS[consentPrompt]
          : aboutOpen
            ? 'Acerca de'
            : 'Ajustes'
      }
      onClose={onClose}
      onDismiss={
        consentPrompt
          ? () => setConsentPrompt(null)
          : aboutOpen
            ? () => setAboutOpen(false)
            : undefined
      }
    >
      {consentPrompt === 'receipt' ? (
        <ReceiptConsentBody onDecision={handleConsentDecision} />
      ) : consentPrompt === 'classify' ? (
        <ClassifyConsentBody onDecision={handleConsentDecision} />
      ) : aboutOpen ? (
        <AboutBody onBack={() => setAboutOpen(false)} />
      ) : (
        <div className="modal-sheet__body">
          <header className="settings-sheet__identity">
            <span className="settings-sheet__avatar" aria-hidden="true">
              {user?.photoUrl ? (
                <img src={user.photoUrl} alt="" />
              ) : (
                <span>{user?.displayName?.[0] ?? '?'}</span>
              )}
            </span>
            <span className="settings-sheet__who">
              <span className="settings-sheet__name">{user?.displayName}</span>
              <span className="settings-sheet__email">{user?.email}</span>
            </span>
          </header>

          <section className="settings-sheet__block">
            <h3 className="settings-sheet__eyebrow">Aspecto</h3>
            <div
              role="radiogroup"
              aria-label="Aspecto"
              className="settings-sheet__segment"
            >
              {THEME_OPTIONS.map(({ value, label }, index) => (
                <button
                  key={value}
                  ref={(el) => {
                    themeRefs.current[index] = el
                  }}
                  type="button"
                  role="radio"
                  aria-checked={themePref === value}
                  tabIndex={themePref === value ? 0 : -1}
                  className="settings-sheet__segment-btn"
                  onClick={() => selectTheme(index)}
                  onKeyDown={(event) => onThemeKeyDown(event, index)}
                >
                  {label}
                </button>
              ))}
            </div>
          </section>

          {showSwitches && (
            <section className="settings-sheet__block">
              {showPush &&
                (isIOS && !isInstalled ? (
                  <button
                    type="button"
                    className="settings-sheet__row settings-sheet__row--action"
                    onClick={() =>
                      installRowRef.current?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'center',
                      })
                    }
                  >
                    <span className="settings-sheet__row-text">
                      <span className="settings-sheet__row-title">
                        Notificaciones en este dispositivo
                      </span>
                      <span className="settings-sheet__row-subtitle">
                        En iPhone hay que instalar la app en la pantalla de
                        inicio
                      </span>
                    </span>
                    <ChevronRight
                      size={14}
                      className="settings-sheet__chevron"
                      aria-hidden="true"
                    />
                  </button>
                ) : permission === 'denied' ? (
                  <>
                    <div className="settings-sheet__row">
                      <span className="settings-sheet__row-text">
                        <span className="settings-sheet__row-title">
                          Notificaciones en este dispositivo
                        </span>
                        <span className="settings-sheet__row-subtitle">
                          Bloqueadas por {pushBlocker}
                        </span>
                      </span>
                      <button
                        type="button"
                        className="settings-sheet__inline-action"
                        aria-expanded={howOpen}
                        onClick={() => setHowOpen((open) => !open)}
                      >
                        Cómo
                      </button>
                    </div>
                    {howOpen && (
                      <p className="settings-sheet__how-text">
                        Actívalas en los ajustes de {pushBlocker} para volver a
                        recibirlas.
                      </p>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={pushOn}
                    className="settings-sheet__row settings-sheet__row--action"
                    aria-disabled={enabling}
                    onClick={async () => {
                      if (enabling) return
                      if (pushOn)
                        await disablePush(getToken).catch(() => undefined)
                      else await enable()
                      setPushOn(isPushEnabled())

                      setPermission(permissionState())
                    }}
                  >
                    <span className="settings-sheet__row-text">
                      <span className="settings-sheet__row-title">
                        Notificaciones en este dispositivo
                      </span>
                      <span className="settings-sheet__row-subtitle">
                        {enabling
                          ? 'Activando…'
                          : pushOn
                            ? 'Cuando alguien añada o compre en tus listas'
                            : permission === 'granted'
                              ? 'Se vuelven a encender sin volver a preguntar'
                              : 'El sistema te lo preguntará una sola vez'}
                      </span>
                    </span>
                    <span className="settings-sheet__switch" aria-hidden="true">
                      <span className="settings-sheet__knob" />
                    </span>
                  </button>
                ))}

              {showReceiptScanning && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={consents.receipt === 'granted'}
                  className="settings-sheet__row settings-sheet__row--action"
                  onClick={() => handleConsentToggle('receipt')}
                >
                  <span className="settings-sheet__row-text">
                    <span className="settings-sheet__row-title">
                      Leer tickets con IA
                    </span>
                    <span className="settings-sheet__row-subtitle">
                      {consents.receipt === 'granted'
                        ? 'Leemos tus tickets con IA y los guardamos'
                        : 'Desde una foto o un PDF'}
                    </span>
                  </span>
                  <span className="settings-sheet__switch" aria-hidden="true">
                    <span className="settings-sheet__knob" />
                  </span>
                </button>
              )}

              {showClassify && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={consents.classify === 'granted'}
                  className="settings-sheet__row settings-sheet__row--action"
                  onClick={() => handleConsentToggle('classify')}
                >
                  <span className="settings-sheet__row-text">
                    <span className="settings-sheet__row-title">
                      Clasificar productos con IA
                    </span>
                    <span className="settings-sheet__row-subtitle">
                      {consents.classify === 'granted'
                        ? 'Cada noche la IA agrupa por tipo los productos de tus listas'
                        : 'Agrupa por tipo los productos de tus listas'}
                    </span>
                  </span>
                  <span className="settings-sheet__switch" aria-hidden="true">
                    <span className="settings-sheet__knob" />
                  </span>
                </button>
              )}
            </section>
          )}

          <section className="settings-sheet__block">
            <h3 className="settings-sheet__eyebrow">La app</h3>
            {showInstallRow &&
              (isInstallable ? (
                <button
                  type="button"
                  ref={setInstallRowRef}
                  className="settings-sheet__row settings-sheet__row--action"
                  onClick={() => void promptInstall()}
                >
                  <span className="settings-sheet__row-text">
                    <span className="settings-sheet__row-title">
                      Instalar en la pantalla de inicio
                    </span>
                  </span>
                  <ChevronRight
                    size={14}
                    className="settings-sheet__chevron"
                    aria-hidden="true"
                  />
                </button>
              ) : (
                <div ref={setInstallRowRef} className="settings-sheet__row">
                  <span className="settings-sheet__row-text">
                    <span className="settings-sheet__row-title">
                      Instalar en la pantalla de inicio
                    </span>
                    <span className="settings-sheet__row-subtitle">
                      Compartir → Añadir a pantalla de inicio
                    </span>
                  </span>
                </div>
              ))}
            <button
              type="button"
              className="settings-sheet__row settings-sheet__row--action"
              onClick={onFeedback}
            >
              <span className="settings-sheet__row-text">
                <span className="settings-sheet__row-title">
                  Contar algo al equipo
                </span>
              </span>
              <ChevronRight
                size={14}
                className="settings-sheet__chevron"
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              className="settings-sheet__row settings-sheet__row--action"
              onClick={() => setAboutOpen(true)}
            >
              <span className="settings-sheet__row-text">
                <span className="settings-sheet__row-title">Acerca de</span>
              </span>
              <ChevronRight
                size={14}
                className="settings-sheet__chevron"
                aria-hidden="true"
              />
            </button>
          </section>

          <footer className="settings-sheet__footer">
            <button
              type="button"
              className="settings-sheet__signout"
              onClick={() => void signOut()}
            >
              Salir de la cuenta
            </button>
          </footer>
        </div>
      )}
    </Sheet>
  )
}
