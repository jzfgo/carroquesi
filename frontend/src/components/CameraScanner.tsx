import { BarcodeDetectorPolyfill } from '@undecaf/barcode-detector-polyfill'
import { CameraOff, X } from 'lucide-react'
import {
  type ReactNode,
  type TouchEvent,
  useEffect,
  useRef,
  useState,
} from 'react'
import './BarcodeScanner.css'

type DetectorConstructor = typeof BarcodeDetectorPolyfill

interface Props {
  formats: string[]
  hint: string
  caption?: ReactNode
  wide?: boolean
  onDetect: (rawValue: string) => void
  onClose: () => void
}

function hasCamera() {
  return typeof navigator.mediaDevices?.getUserMedia === 'function'
}

export function CameraScanner({
  formats,
  hint,
  caption,
  wide = false,
  onDetect,
  onClose,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const scanningRef = useRef(true)
  const [cameraError, setCameraError] = useState(() => !hasCamera())

  function stopStream() {
    streamRef.current?.getTracks().forEach((t) => t.stop())
    streamRef.current = null
  }

  useEffect(() => {
    if (!hasCamera()) return
    scanningRef.current = true
    const g = globalThis as unknown as {
      BarcodeDetector?: DetectorConstructor
    }
    const DetectorClass: DetectorConstructor =
      typeof g.BarcodeDetector !== 'undefined'
        ? g.BarcodeDetector!
        : BarcodeDetectorPolyfill
    const detector = new DetectorClass({ formats })

    async function scan() {
      if (!scanningRef.current || !videoRef.current) return
      const barcodes = await detector.detect(videoRef.current).catch(() => [])
      if (barcodes.length > 0) {
        scanningRef.current = false
        stopStream()
        onDetect(barcodes[0].rawValue)
        return
      }
      if (scanningRef.current) requestAnimationFrame(scan)
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'environment' } })
      .then((stream) => {
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          requestAnimationFrame(scan)
          try {
            videoRef.current.play()?.catch(() => {})
          } catch {
            return
          }
        }
      })
      .catch(() => setCameraError(true))

    return () => {
      scanningRef.current = false
      stopStream()
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (cameraError) {
    return (
      <div className="barcode-scanner barcode-scanner--error" {...stopTouches}>
        <CameraOff size={32} />
        <p>No se pudo acceder a la cámara.</p>
        <button
          className="barcode-scanner__error-btn"
          onClick={onClose}
          aria-label="Cerrar escáner"
        >
          Cerrar
        </button>
      </div>
    )
  }

  return (
    <div className="barcode-scanner" {...stopTouches}>
      <video
        ref={videoRef}
        className="barcode-scanner__video"
        playsInline
        muted
      />
      <div className="barcode-scanner__overlay">
        <div
          className={`barcode-scanner__frame${
            wide ? ' barcode-scanner__frame--wide' : ''
          }`}
        />
        <p className="barcode-scanner__hint">{hint}</p>
      </div>
      {caption && <div className="barcode-scanner__caption">{caption}</div>}
      <button
        className="barcode-scanner__close"
        aria-label="Cerrar escáner"
        onClick={() => {
          scanningRef.current = false
          stopStream()
          onClose()
        }}
      >
        <X size={20} />
      </button>
    </div>
  )
}

const stop = (e: TouchEvent) => e.stopPropagation()
const stopTouches = { onTouchStart: stop, onTouchMove: stop, onTouchEnd: stop }
