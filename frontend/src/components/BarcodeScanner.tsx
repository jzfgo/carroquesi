import { useEffect, useRef } from 'react'
import { ApiError, getBarcode } from '../lib/api'
import type { BarcodeRead } from '../types'
import { CameraScanner } from './CameraScanner'

interface Props {
  getToken: () => Promise<string>
  onResult: (product: BarcodeRead) => void
  onNotFound: (ean: string) => void
  onError: (message: string) => void
  onClose: () => void
}

export function BarcodeScanner({
  getToken,
  onResult,
  onNotFound,
  onError,
  onClose,
}: Props) {
  const activeRef = useRef(true)

  useEffect(() => {
    activeRef.current = true
    return () => {
      activeRef.current = false
    }
  }, [])

  function handleClose() {
    activeRef.current = false
    onClose()
  }

  async function lookUp(ean: string) {
    try {
      const product = await getBarcode(getToken, ean)
      if (!activeRef.current) return
      onResult(product)
    } catch (err) {
      if (!activeRef.current) return
      if (err instanceof ApiError && err.status === 404) {
        onNotFound(ean)
      } else if (err instanceof ApiError && err.status === 503) {
        onError('Servicio no disponible, inténtalo más tarde')
      } else {
        onError('Error al buscar el producto')
      }
    }
  }

  return (
    <CameraScanner
      formats={['ean_8', 'ean_13']}
      hint="Apunta al código de barras"
      onDetect={(ean) => void lookUp(ean)}
      onClose={handleClose}
    />
  )
}
