import { ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { useFeatureFlags } from '../contexts/FeatureFlagsContext'
import { useApplePlatform } from '../hooks/useApplePlatform'
import { usePWAInstall } from '../hooks/usePWAInstall'
import { issueApiKey, openShortcutImport, regenerateApiKey } from '../lib/api'
import { copyToClipboard } from '../lib/clipboard'
import { FLAGS } from '../lib/featureFlags'
import {
  canReceivePush,
  disablePush,
  enablePush,
  isPushEnabled,
  permissionState,
} from '../lib/push'
import {
  getPreference,
  setPreference,
  type ThemePreference,
} from '../lib/theme'
import { ReceiptConsentBody } from './ReceiptConsentBody'
import './SettingsSheet.css'
import { Sheet, type SheetHandle } from './Sheet'

interface Props {
  defaultListName: string | null
  onFeedback: () => void
  onToast: (message: string) => void
  onClose: () => void
}

const MASK = '••••••••••••••••'

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Claro' },
  { value: 'dark', label: 'Oscuro' },
  { value: 'system', label: 'Sistema' },
]

export function SettingsSheet({
  defaultListName,
  onFeedback,
  onToast,
  onClose,
}: Props) {
  const { user, getToken, signOut, recordReceiptConsent } = useAuth()
  const { isEnabled } = useFeatureFlags()
  const isApplePlatform = useApplePlatform()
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
  const [howOpen, setHowOpen] = useState(false)
  const installRowRef = useRef<HTMLElement | null>(null)
  const setInstallRowRef = (el: HTMLElement | null) => {
    installRowRef.current = el
  }

  const hasSiriTarget = defaultListName !== null
  const [shownKey, setShownKey] = useState<string | null>(null)
  const [keyLoading, setKeyLoading] = useState(isApplePlatform && hasSiriTarget)
  const [confirming, setConfirming] = useState(false)
  const [regenerating, setRegenerating] = useState(false)

  const [consentPrompt, setConsentPrompt] = useState(false)
  const receiptConsent = user?.receiptConsent ?? null

  const writeConsent = (consent: 'granted' | 'declined') => {
    void recordReceiptConsent(consent).catch(() => {
      onToast('No se pudo guardar tu preferencia. Inténtalo de nuevo.')
    })
  }

  const handleConsentToggle = () => {
    if (receiptConsent === 'granted') writeConsent('declined')
    else setConsentPrompt(true)
  }

  const handleConsentDecision = (consent: 'granted' | 'declined') => {
    writeConsent(consent)
    setConsentPrompt(false)
  }

  useEffect(() => {
    if (!isApplePlatform || !hasSiriTarget) return
    let cancelled = false
    issueApiKey(getToken)
      .then(({ key }) => {
        if (!cancelled) setShownKey(key)
      })
      .catch(() => {
        if (!cancelled)
          onToast('No se pudo preparar el atajo de Siri. Inténtalo de nuevo.')
      })
      .finally(() => {
        if (!cancelled) setKeyLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [isApplePlatform, hasSiriTarget, getToken, onToast])

  const cancelConfirm = () => {
    if (!regenerating) setConfirming(false)
  }

  async function handleConfirmRegenerate() {
    setRegenerating(true)
    try {
      const { key } = await regenerateApiKey(getToken)
      setShownKey(key)
    } catch {
      onToast('No se pudo regenerar la clave. Inténtalo de nuevo.')
    }
    setRegenerating(false)
    setConfirming(false)
  }

  async function handleCopyKey() {
    if (!shownKey) return
    const ok = await copyToClipboard(shownKey)
    onToast(ok ? 'Clave copiada' : 'No se pudo copiar la clave')
  }

  const showAvisos =
    isEnabled(FLAGS.PUSH_NOTIFICATIONS) &&
    (canReceivePush({ isIOS, isInstalled }) || (isIOS && !isInstalled))
  const showInstallRow = (isInstallable || isIOS) && !isInstalled
  const showReceiptScanning = isEnabled(FLAGS.AI_RECEIPT_SCANNING)

  return (
    <Sheet
      ref={sheetRef}
      className="settings-sheet"
      step={confirming ? 'confirm' : consentPrompt ? 'consent' : 'main'}
      label={
        confirming
          ? 'Regenerar clave'
          : consentPrompt
            ? 'Escaneo de tickets'
            : 'Ajustes'
      }
      onClose={onClose}
      onDismiss={
        confirming
          ? cancelConfirm
          : consentPrompt
            ? () => setConsentPrompt(false)
            : undefined
      }
    >
      {confirming ? (
        <div className="settings-sheet__confirm">
          <h2 className="settings-sheet__confirm-title">Regenerar clave</h2>
          <p className="settings-sheet__confirm-warning">
            Se invalidará tu clave actual y tendrás que pegar la nueva en el
            atajo.
          </p>
          <button
            type="button"
            className="settings-sheet__confirm-btn"
            disabled={regenerating}
            onClick={() => void handleConfirmRegenerate()}
          >
            {regenerating ? 'Regenerando…' : 'Sí, regenerar'}
          </button>
          <button
            type="button"
            className="settings-sheet__cancel-btn"
            disabled={regenerating}
            onClick={cancelConfirm}
          >
            Cancelar
          </button>
        </div>
      ) : consentPrompt ? (
        <ReceiptConsentBody onDecision={handleConsentDecision} />
      ) : (
        <>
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

          {showAvisos && (
            <section className="settings-sheet__block">
              <h3 className="settings-sheet__eyebrow">Avisos</h3>
              {isIOS && !isInstalled ? (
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
                      Avisos en este dispositivo
                    </span>
                    <span className="settings-sheet__row-subtitle">
                      En iPhone hay que instalar la app en la pantalla de inicio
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
                        Avisos en este dispositivo
                      </span>
                      <span className="settings-sheet__row-subtitle">
                        Bloqueados en los ajustes del sistema, no aquí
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
                      Actívalos en los ajustes de tu navegador para volver a
                      recibirlos.
                    </p>
                  )}
                </>
              ) : (
                <button
                  type="button"
                  role="switch"
                  aria-checked={pushOn}
                  className="settings-sheet__row settings-sheet__row--action"
                  onClick={async () => {
                    if (pushOn)
                      await disablePush(getToken).catch(() => undefined)
                    else await enablePush(getToken).catch(() => undefined)
                    setPushOn(isPushEnabled())

                    setPermission(permissionState())
                  }}
                >
                  <span className="settings-sheet__row-text">
                    <span className="settings-sheet__row-title">
                      Avisos en este dispositivo
                    </span>
                    <span className="settings-sheet__row-subtitle">
                      {pushOn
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
              )}
            </section>
          )}

          {isApplePlatform && (
            <section className="settings-sheet__block">
              <h3 className="settings-sheet__eyebrow">Atajo de Siri</h3>
              {hasSiriTarget ? (
                <>
                  <div className="settings-sheet__row">
                    <span className="settings-sheet__row-text">
                      <span className="settings-sheet__row-title">
                        Añade a «{defaultListName}»
                      </span>
                      <span className="settings-sheet__row-subtitle">
                        La lista predeterminada
                      </span>
                    </span>
                  </div>
                  <div className="settings-sheet__row">
                    <span className="settings-sheet__row-text">
                      <span className="settings-sheet__row-title">
                        Tu clave
                      </span>
                      {keyLoading ? (
                        <span className="settings-sheet__row-subtitle">
                          Cargando…
                        </span>
                      ) : (
                        <span className="settings-sheet__row-subtitle settings-sheet__row-subtitle--mono">
                          {MASK}
                        </span>
                      )}
                    </span>
                    {!keyLoading && (
                      <span className="settings-sheet__row-actions">
                        {shownKey && (
                          <button
                            type="button"
                            className="settings-sheet__inline-action"
                            onClick={() => void handleCopyKey()}
                          >
                            Copiar
                          </button>
                        )}
                        <button
                          type="button"
                          className="settings-sheet__inline-action settings-sheet__inline-action--neutral"
                          onClick={() => setConfirming(true)}
                        >
                          Regenerar
                        </button>
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="settings-sheet__row settings-sheet__row--action"
                    onClick={() => openShortcutImport()}
                  >
                    <span className="settings-sheet__row-text">
                      <span className="settings-sheet__row-title">
                        Añadir el atajo a Shortcuts
                      </span>
                    </span>
                    <ChevronRight
                      size={14}
                      className="settings-sheet__chevron"
                      aria-hidden="true"
                    />
                  </button>
                </>
              ) : (
                <div className="settings-sheet__row">
                  <span className="settings-sheet__row-text">
                    <span className="settings-sheet__row-title">
                      Añade a tu lista predeterminada
                    </span>
                    <span className="settings-sheet__row-subtitle">
                      Marca una lista como predeterminada para usar el atajo de
                      Siri
                    </span>
                  </span>
                </div>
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
          </section>

          {showReceiptScanning && (
            <section className="settings-sheet__block">
              <h3 className="settings-sheet__eyebrow">Escaneo de tickets</h3>
              <button
                type="button"
                role="switch"
                aria-checked={receiptConsent === 'granted'}
                className="settings-sheet__row settings-sheet__row--action"
                onClick={handleConsentToggle}
              >
                <span className="settings-sheet__row-text">
                  <span className="settings-sheet__row-title">
                    Leer tickets con IA
                  </span>
                  <span className="settings-sheet__row-subtitle">
                    {receiptConsent === 'granted'
                      ? 'Leemos tus tickets con IA y los guardamos'
                      : 'Actívalo para leer un ticket desde una foto o un PDF'}
                  </span>
                </span>
                <span className="settings-sheet__switch" aria-hidden="true">
                  <span className="settings-sheet__knob" />
                </span>
              </button>
            </section>
          )}

          <footer className="settings-sheet__footer">
            <button
              type="button"
              className="settings-sheet__signout"
              onClick={() => void signOut()}
            >
              Salir de la cuenta
            </button>
            <span className="settings-sheet__version">v{__APP_VERSION__}</span>
          </footer>
        </>
      )}
    </Sheet>
  )
}
