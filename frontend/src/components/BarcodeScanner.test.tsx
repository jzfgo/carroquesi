import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import type { Mock } from 'vitest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../lib/api'
import { ApiError } from '../lib/api'
import type { BarcodeRead } from '../types'
import { BarcodeScanner } from './BarcodeScanner'

vi.mock('@undecaf/barcode-detector-polyfill', () => ({
  BarcodeDetectorPolyfill: class {
    detect() {
      return Promise.resolve([])
    }
  },
}))

vi.mock('../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/api')>()
  return { ...actual, getBarcode: vi.fn() }
})

const mockGetToken = () => Promise.resolve('token')

beforeEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()

  vi.spyOn(HTMLVideoElement.prototype, 'play').mockResolvedValue(undefined)

  const mockTrack = { stop: vi.fn() }
  const mockStream = { getTracks: () => [mockTrack] }
  Object.defineProperty(navigator, 'mediaDevices', {
    value: { getUserMedia: vi.fn(async () => mockStream) },
    configurable: true,
  })

  vi.stubGlobal(
    'BarcodeDetector',
    class {
      detect = vi.fn(async () => [])
    },
  )

  let rafCalled = false
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    if (!rafCalled) {
      rafCalled = true
      cb(0)
    }
    return 0
  })
})

describe('BarcodeScanner', () => {
  it('renders a close button', () => {
    render(
      <BarcodeScanner
        getToken={mockGetToken}
        onResult={vi.fn()}
        onNotFound={vi.fn()}
        onError={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(screen.getByRole('button', { name: /cerrar/i })).toBeInTheDocument()
  })

  it('calls onClose when close button is tapped', async () => {
    const onClose = vi.fn()
    render(
      <BarcodeScanner
        getToken={mockGetToken}
        onResult={vi.fn()}
        onNotFound={vi.fn()}
        onError={vi.fn()}
        onClose={onClose}
      />,
    )
    await userEvent.click(screen.getByRole('button', { name: /cerrar/i }))
    expect(onClose).toHaveBeenCalled()
  })

  it('says the camera is unavailable outside a secure context', () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: undefined,
      configurable: true,
    })
    render(
      <BarcodeScanner
        getToken={mockGetToken}
        onResult={vi.fn()}
        onNotFound={vi.fn()}
        onError={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(
      screen.getByText('No se pudo acceder a la cámara.'),
    ).toBeInTheDocument()
  })

  it('says the camera is unavailable when getUserMedia is missing', () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {},
      configurable: true,
    })
    render(
      <BarcodeScanner
        getToken={mockGetToken}
        onResult={vi.fn()}
        onNotFound={vi.fn()}
        onError={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    expect(
      screen.getByText('No se pudo acceder a la cámara.'),
    ).toBeInTheDocument()
  })

  it('calls onResult with product when barcode found', async () => {
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        detect = vi.fn(async () => [{ rawValue: '8411327122016' }])
      },
    )
    const product = { name: 'Leche', brand: 'Pascual', stores: [] }
    ;(api.getBarcode as Mock).mockResolvedValue(product)

    const onResult = vi.fn()
    render(
      <BarcodeScanner
        getToken={mockGetToken}
        onResult={onResult}
        onNotFound={vi.fn()}
        onError={vi.fn()}
        onClose={vi.fn()}
      />,
    )
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(product))
  })

  it('still delivers the result under StrictMode double mounting', async () => {
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        detect = vi.fn(async () => [{ rawValue: '8411327122016' }])
      },
    )
    const product = { name: 'Leche', brand: 'Pascual', stores: [] }
    ;(api.getBarcode as Mock).mockResolvedValue(product)

    const onResult = vi.fn()
    render(
      <StrictMode>
        <BarcodeScanner
          getToken={mockGetToken}
          onResult={onResult}
          onNotFound={vi.fn()}
          onError={vi.fn()}
          onClose={vi.fn()}
        />
      </StrictMode>,
    )
    await waitFor(() => expect(onResult).toHaveBeenCalledWith(product))
  })

  it('calls onNotFound with the read code when backend returns 404', async () => {
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        detect = vi.fn(async () => [{ rawValue: '8411327122016' }])
      },
    )
    ;(api.getBarcode as Mock).mockRejectedValue(new ApiError(404, 'not found'))

    const onNotFound = vi.fn()
    const onError = vi.fn()
    render(
      <BarcodeScanner
        getToken={mockGetToken}
        onResult={vi.fn()}
        onNotFound={onNotFound}
        onError={onError}
        onClose={vi.fn()}
      />,
    )
    await waitFor(() =>
      expect(onNotFound).toHaveBeenCalledWith('8411327122016'),
    )
    expect(onError).not.toHaveBeenCalled()
  })

  it('calls onError with service unavailable message when backend returns 503', async () => {
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        detect = vi.fn(async () => [{ rawValue: '8411327122016' }])
      },
    )
    ;(api.getBarcode as Mock).mockRejectedValue(
      new ApiError(503, 'unavailable'),
    )

    const onError = vi.fn()
    render(
      <BarcodeScanner
        getToken={mockGetToken}
        onResult={vi.fn()}
        onNotFound={vi.fn()}
        onError={onError}
        onClose={vi.fn()}
      />,
    )
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith(
        'Servicio no disponible, inténtalo más tarde',
      ),
    )
  })

  it('calls onError with generic message for unexpected errors', async () => {
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        detect = vi.fn(async () => [{ rawValue: '8411327122016' }])
      },
    )
    ;(api.getBarcode as Mock).mockRejectedValue(new Error('network failure'))

    const onError = vi.fn()
    render(
      <BarcodeScanner
        getToken={mockGetToken}
        onResult={vi.fn()}
        onNotFound={vi.fn()}
        onError={onError}
        onClose={vi.fn()}
      />,
    )
    await waitFor(() =>
      expect(onError).toHaveBeenCalledWith('Error al buscar el producto'),
    )
  })

  it('drops a lookup result that arrives after the scanner is closed', async () => {
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        detect = vi.fn(async () => [{ rawValue: '8411327122016' }])
      },
    )
    let resolveLookup!: (product: BarcodeRead) => void
    ;(api.getBarcode as Mock).mockReturnValueOnce(
      new Promise<BarcodeRead>((resolve) => {
        resolveLookup = resolve
      }),
    )

    const onResult = vi.fn()
    const onNotFound = vi.fn()
    const onError = vi.fn()
    const onClose = vi.fn()
    render(
      <BarcodeScanner
        getToken={mockGetToken}
        onResult={onResult}
        onNotFound={onNotFound}
        onError={onError}
        onClose={onClose}
      />,
    )

    await waitFor(() =>
      expect(api.getBarcode).toHaveBeenCalledWith(
        mockGetToken,
        '8411327122016',
      ),
    )

    await userEvent.click(screen.getByRole('button', { name: /cerrar/i }))
    expect(onClose).toHaveBeenCalled()

    await act(async () => {
      resolveLookup({
        ean: '8411327122016',
        name: 'Leche',
        brand: 'Pascual',
        stores: [],
        pack: null,
        list_pack: null,
      })
      await Promise.resolve()
    })

    expect(onResult).not.toHaveBeenCalled()
    expect(onNotFound).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it('drops a lookup result that arrives after the scanner unmounts', async () => {
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        detect = vi.fn(async () => [{ rawValue: '8411327122016' }])
      },
    )
    let resolveLookup!: (product: BarcodeRead) => void
    ;(api.getBarcode as Mock).mockReturnValueOnce(
      new Promise<BarcodeRead>((resolve) => {
        resolveLookup = resolve
      }),
    )

    const onResult = vi.fn()
    const onNotFound = vi.fn()
    const onError = vi.fn()
    const { unmount } = render(
      <BarcodeScanner
        getToken={mockGetToken}
        onResult={onResult}
        onNotFound={onNotFound}
        onError={onError}
        onClose={vi.fn()}
      />,
    )

    await waitFor(() =>
      expect(api.getBarcode).toHaveBeenCalledWith(
        mockGetToken,
        '8411327122016',
      ),
    )

    unmount()

    await act(async () => {
      resolveLookup({
        ean: '8411327122016',
        name: 'Leche',
        brand: 'Pascual',
        stores: [],
        pack: null,
        list_pack: null,
      })
      await Promise.resolve()
    })

    expect(onResult).not.toHaveBeenCalled()
    expect(onNotFound).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it('drops a 404 or error that arrives after the scanner unmounts', async () => {
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        detect = vi.fn(async () => [{ rawValue: '8411327122016' }])
      },
    )
    let rejectLookup!: (err: unknown) => void
    ;(api.getBarcode as Mock).mockReturnValueOnce(
      new Promise<BarcodeRead>((_, reject) => {
        rejectLookup = reject
      }),
    )

    const onResult = vi.fn()
    const onNotFound = vi.fn()
    const onError = vi.fn()
    const { unmount } = render(
      <BarcodeScanner
        getToken={mockGetToken}
        onResult={onResult}
        onNotFound={onNotFound}
        onError={onError}
        onClose={vi.fn()}
      />,
    )

    await waitFor(() =>
      expect(api.getBarcode).toHaveBeenCalledWith(
        mockGetToken,
        '8411327122016',
      ),
    )

    unmount()

    await act(async () => {
      rejectLookup(new ApiError(404, 'not found'))
      await Promise.resolve()
    })

    expect(onResult).not.toHaveBeenCalled()
    expect(onNotFound).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })

  it('drops an error that arrives after the scanner is closed', async () => {
    vi.stubGlobal(
      'BarcodeDetector',
      class {
        detect = vi.fn(async () => [{ rawValue: '8411327122016' }])
      },
    )
    let rejectLookup!: (err: unknown) => void
    ;(api.getBarcode as Mock).mockReturnValueOnce(
      new Promise<BarcodeRead>((_, reject) => {
        rejectLookup = reject
      }),
    )

    const onResult = vi.fn()
    const onNotFound = vi.fn()
    const onError = vi.fn()
    render(
      <BarcodeScanner
        getToken={mockGetToken}
        onResult={onResult}
        onNotFound={onNotFound}
        onError={onError}
        onClose={vi.fn()}
      />,
    )

    await waitFor(() =>
      expect(api.getBarcode).toHaveBeenCalledWith(
        mockGetToken,
        '8411327122016',
      ),
    )

    await userEvent.click(screen.getByRole('button', { name: /cerrar/i }))

    await act(async () => {
      rejectLookup(new ApiError(503, 'unavailable'))
      await Promise.resolve()
    })

    expect(onResult).not.toHaveBeenCalled()
    expect(onNotFound).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })
})
