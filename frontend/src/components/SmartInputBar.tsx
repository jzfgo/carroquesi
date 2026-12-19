import { ArrowUp, ScanBarcode, Store, Tag, X } from 'lucide-react'
import { useRef, useState } from 'react'
import { formatPack } from '../lib/packFormat'
import { FIELD_SIGILS, parseInput } from '../lib/parseInput'
import { clientSideSuggestions } from '../lib/suggestions'
import type { ListItem, ParsedInput, Suggestion } from '../types'
import './SmartInputBar.css'

const SIGIL_FIELDS: Record<string, 'brand' | 'stores'> = {
  [FIELD_SIGILS.brand]: 'brand',
  [FIELD_SIGILS.stores]: 'stores',
}

const SIGIL_CLASS = `[${Object.values(FIELD_SIGILS)
  .map((s) => s.replace(/[\\\]^-]/g, '\\$&'))
  .join('')}]`
const ACTIVE_SIGIL_RE = new RegExp(
  `(?:^|\\s)(${SIGIL_CLASS})(?!.*\\s${SIGIL_CLASS})`,
  's',
)

function getActiveSigil(
  raw: string,
): { sigil: string; partial: string; start: number } | null {
  const masked = raw.replace(/"[^"]*"|'[^']*'/g, (m) => 'x'.repeat(m.length))
  const match = ACTIVE_SIGIL_RE.exec(masked)
  if (!match) return null
  const start = match.index + match[0].length - 1
  if (masked.slice(start) !== raw.slice(start)) return null
  return {
    sigil: raw[start],
    partial: raw.slice(start + 1).replace(/^["']/, ''),
    start,
  }
}

function sigilValue(label: string): string {
  if (!/\s/.test(label)) return label
  const quote = label.includes('"') ? "'" : '"'
  return quote + label + quote
}

function hasSigil(parsed: ParsedInput): boolean {
  return (
    parsed.quantity !== null ||
    parsed.brand !== null ||
    parsed.stores.length > 0 ||
    parsed.pack !== undefined
  )
}

function packLabel(pack: NonNullable<ParsedInput['pack']>): string {
  const text = formatPack(pack)
  return pack.count > 1 && pack.content != null ? `pack de ${text}` : text
}

interface Props {
  value: string
  parsed: ParsedInput
  items: ListItem[]
  suggestions: Suggestion[]
  onChange: (v: string) => void
  onSubmit: () => void
  onSuggestionAdd?: (suggestion: Suggestion) => void
  onClear: () => void
  onScanRequest: () => void
  onEanSearch: (ean: string) => void
  eanLoading?: boolean
  eanError?: string | null
  inferredStoreChip?: string | null
  onDismissInferredStore?: () => void
}

export function SmartInputBar({
  value,
  parsed,
  items,
  suggestions,
  onChange,
  onSubmit,
  onSuggestionAdd,
  onClear,
  onScanRequest,
  onEanSearch,
  eanLoading,
  eanError,
  inferredStoreChip,
  onDismissInferredStore,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [focused, setFocused] = useState(false)
  const activeSigil = getActiveSigil(value)
  const fieldSigil =
    activeSigil && activeSigil.sigil in SIGIL_FIELDS ? activeSigil.sigil : null

  const committed = fieldSigil
    ? parseInput(value.slice(0, activeSigil!.start))
    : null

  const displaySuggestions = fieldSigil
    ? fieldSigil === FIELD_SIGILS.brand && committed!.brand
      ? []
      : clientSideSuggestions(
          items,
          SIGIL_FIELDS[fieldSigil],
          activeSigil!.partial,
          fieldSigil === FIELD_SIGILS.brand
            ? []
            : /\s$/.test(activeSigil!.partial)
              ? [...committed!.stores, activeSigil!.partial]
              : committed!.stores,
        )
    : suggestions.slice(0, 5)

  const inEanMode = parsed.ean != null
  const showPreview = !inEanMode && hasSigil(parsed)
  const hasName = parsed.name.trim().length > 0
  const nameError = showPreview && !hasName
  const canSubmit = hasName && parsed.pack !== null

  function suggestionLabel(suggestion: string | Suggestion): string {
    return typeof suggestion === 'string' ? suggestion : suggestion.name
  }

  function applySuggestion(suggestion: string | Suggestion) {
    if (!fieldSigil) {
      if (typeof suggestion === 'string') {
        onChange(suggestion)
      } else {
        onSuggestionAdd?.(suggestion)
      }
      return
    }
    onChange(
      value.slice(0, activeSigil!.start) +
        fieldSigil +
        sigilValue(suggestionLabel(suggestion)) +
        ' ',
    )
  }

  return (
    <div className="smart-input">
      {(inferredStoreChip || displaySuggestions.length > 0) && (
        <div className="smart-input__suggestions">
          {inferredStoreChip && onDismissInferredStore && (
            <button
              className="smart-input__suggestion smart-input__suggestion--inferred"
              data-testid="inferred-store-chip"
              onClick={onDismissInferredStore}
              type="button"
            >
              <Store size={13} /> {inferredStoreChip}{' '}
              <X size={13} aria-hidden="true" />
            </button>
          )}
          {displaySuggestions.map((s, i) => (
            <button
              key={suggestionLabel(s)}
              className={`smart-input__suggestion${i === 0 ? ' smart-input__suggestion--top' : ''}`}
              onClick={() => applySuggestion(s)}
            >
              {suggestionLabel(s)}
            </button>
          ))}
        </div>
      )}

      {inEanMode && (
        <div className="smart-input__preview" data-testid="ean-preview">
          <span className="smart-input__ean-code">{parsed.ean}</span>
          {eanError ? (
            <span className="smart-input__preview-error">{eanError}</span>
          ) : (
            <>
              {parsed.brand && (
                <span className="smart-input__preview-tag">
                  <Tag size={13} /> {parsed.brand}
                </span>
              )}
              {parsed.stores.map((s) => (
                <span key={s} className="smart-input__preview-tag">
                  <Store size={13} /> {s}
                </span>
              ))}
              <button
                className="smart-input__buscar"
                onClick={() => onEanSearch(parsed.ean!)}
                disabled={!!eanLoading}
                aria-label="Buscar producto"
                type="button"
              >
                {eanLoading ? '…' : 'Buscar'}
              </button>
            </>
          )}
        </div>
      )}

      {!inEanMode && showPreview && (
        <div className="smart-input__preview" data-testid="parse-preview">
          {nameError && (
            <span className="smart-input__preview-error">
              Sin nombre de producto
            </span>
          )}
          {!nameError && (
            <span className="smart-input__preview-name">{parsed.name}</span>
          )}
          {(parsed.quantity || parsed.pack) && (
            <span className="smart-input__preview-qty">
              {[parsed.quantity, parsed.pack && packLabel(parsed.pack)]
                .filter(Boolean)
                .join(' × ')}
            </span>
          )}
          {parsed.pack === null && (
            <span className="smart-input__preview-error">
              Formato no reconocido
            </span>
          )}
          {parsed.brand && (
            <span className="smart-input__preview-tag">
              <Tag size={13} /> {parsed.brand}
            </span>
          )}
          {parsed.stores.map((s) => (
            <span key={s} className="smart-input__preview-tag">
              <Store size={13} /> {s}
            </span>
          ))}
        </div>
      )}

      <div className="smart-input__row">
        <input
          className="smart-input__field"
          type="text"
          ref={inputRef}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && canSubmit) onSubmit()
          }}
          placeholder="Añadir producto…"
          aria-label="Añadir producto"
        />
        {value === '' ? (
          !focused && (
            <button
              className="smart-input__scan"
              onClick={onScanRequest}
              onMouseDown={(e) => e.preventDefault()}
              aria-label="Escanear código de barras"
              type="button"
            >
              <ScanBarcode size={20} />
            </button>
          )
        ) : focused ? (
          <button
            className="smart-input__clear"
            onClick={() => {
              onClear()
              inputRef.current?.focus()
            }}
            onMouseDown={(e) => e.preventDefault()}
            aria-label="Borrar"
            type="button"
          >
            <span className="smart-input__clear-icon" aria-hidden="true" />
          </button>
        ) : (
          <button
            className="smart-input__add"
            onClick={onSubmit}
            onMouseDown={(e) => e.preventDefault()}
            disabled={!canSubmit}
            aria-label="Añadir"
            type="button"
          >
            <ArrowUp size={20} strokeWidth={2.5} aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  )
}
