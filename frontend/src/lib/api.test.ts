import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  acceptInvite,
  ApiError,
  createItem,
  createList,
  deleteList,
  getBarcode,
  getElsewhereMatch,
  getInvitePreview,
  getLabel,
  getLists,
  getListUpdatedAt,
  getPriceHistory,
  issueApiKey,
  regenerateApiKey,
  scanReceipt,
  setClassifyConsent,
  shortcutFileUrl,
  submitFeedback,
  submitWaitlistSignup,
  updateItem,
  updateList,
} from './api'
import { isOnline, reportRequestOutcome } from './connectivity'
import { BACKEND_URL } from './environment'

const mockFetch = vi.fn()
vi.stubGlobal('fetch', mockFetch)

const mockGetToken = vi.fn(async () => 'test-token')

function mockResponse(body: unknown, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(String(body)),
  })
}

beforeEach(() => {
  mockFetch.mockReset()
  mockGetToken.mockReset()
  mockGetToken.mockResolvedValue('test-token')
})

describe('apiFetch — authorization', () => {
  it('calls getToken on every request and sends the token as Bearer', async () => {
    mockFetch.mockReturnValue(mockResponse([]))
    await getLists(mockGetToken)
    expect(mockGetToken).toHaveBeenCalledOnce()
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/lists'),
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer test-token',
        }),
      }),
    )
  })

  it('declares the viewer timezone so day guards judge the right calendar', async () => {
    mockFetch.mockReturnValue(mockResponse([]))
    await getLists(mockGetToken)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/lists'),
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-Client-Timezone': Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      }),
    )
  })
})

describe('ApiError', () => {
  it('carries .status on non-2xx response', async () => {
    mockFetch.mockReturnValue(mockResponse('Not found', 404))
    await expect(getLists(mockGetToken)).rejects.toMatchObject({ status: 404 })
  })

  it('is an instance of ApiError', async () => {
    mockFetch.mockReturnValue(mockResponse('Server error', 500))
    try {
      await getLists(mockGetToken)
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError)
    }
  })
})

describe('getLists', () => {
  it('GET /lists returns parsed JSON', async () => {
    mockFetch.mockReturnValue(mockResponse([{ id: 'l1', name: 'Compras' }]))
    const result = await getLists(mockGetToken)
    expect(result).toEqual([{ id: 'l1', name: 'Compras' }])
  })
})

describe('createList', () => {
  it('POST /lists with name and emoji body', async () => {
    mockFetch.mockReturnValue(mockResponse({ id: 'l1', name: 'Compras' }))
    await createList(mockGetToken, { name: 'Compras', emoji: '🛒' }, 'key-1')
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/lists'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ name: 'Compras', emoji: '🛒' }),
      }),
    )
  })

  it('sends the create key as the Idempotency-Key header', async () => {
    mockFetch.mockReturnValue(mockResponse({ id: 'l1', name: 'Compras' }))
    await createList(mockGetToken, { name: 'Compras', emoji: '🛒' }, 'key-1')
    const init = mockFetch.mock.calls[0][1] as RequestInit
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe(
      'key-1',
    )
  })
})

describe('createItem', () => {
  it('POST /lists/{id}/items', async () => {
    mockFetch.mockReturnValue(mockResponse({ id: 'item-1', name: 'Leche' }))
    await createItem(mockGetToken, 'list-1', { name: 'Leche' })
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/lists/list-1/items'),
      expect.objectContaining({ method: 'POST' }),
    )
  })
})

describe('updateItem', () => {
  it('PATCH /lists/{id}/items/{itemId}', async () => {
    mockFetch.mockReturnValue(mockResponse({ id: 'item-1', purchased: true }))
    await updateItem(mockGetToken, 'list-1', 'item-1', { purchased: true })
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/lists/list-1/items/item-1'),
      expect.objectContaining({ method: 'PATCH' }),
    )
  })
})

describe('getListUpdatedAt', () => {
  it('GET /lists/{id}/updated-at', async () => {
    mockFetch.mockReturnValue(
      mockResponse({ updated_at: '2026-01-01T00:00:00' }),
    )
    const result = (await getListUpdatedAt(mockGetToken, 'list-1')) as {
      updated_at: string
    }
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/lists/list-1/updated-at'),
      expect.any(Object),
    )
    expect(result.updated_at).toBe('2026-01-01T00:00:00')
  })
})

describe('getPriceHistory', () => {
  it('GET the item prices with no query', async () => {
    mockFetch.mockReturnValue(mockResponse({ entries: [] }))
    const result = await getPriceHistory(mockGetToken, 'list-1', 'item-1')
    expect(mockFetch).toHaveBeenCalledWith(
      `${BACKEND_URL}/lists/list-1/items/item-1/prices`,
      expect.any(Object),
    )
    expect(result).toEqual({ entries: [] })
  })
})

describe('updateList', () => {
  it('PATCH /lists/{id} with patch body', async () => {
    mockFetch.mockReturnValue(mockResponse({ id: 'l1', name: 'Nuevo nombre' }))
    await updateList(mockGetToken, 'l1', { name: 'Nuevo nombre' })
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/lists/l1'),
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ name: 'Nuevo nombre' }),
      }),
    )
  })
})

describe('getElsewhereMatch', () => {
  it('GET /lists/{id}/items/elsewhere with the url-encoded name', async () => {
    mockFetch.mockReturnValue(
      mockResponse({
        list_id: 'l2',
        list_name: 'Casa',
        last_purchased_at: '2026-07-12T10:00:00',
      }),
    )
    const match = await getElsewhereMatch(mockGetToken, 'l1', 'pan integral')
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/lists/l1/items/elsewhere?name=pan%20integral'),
      expect.anything(),
    )
    expect(match?.list_name).toBe('Casa')
  })

  it('passes a null (no match) response straight through', async () => {
    mockFetch.mockReturnValue(mockResponse(null))
    const match = await getElsewhereMatch(mockGetToken, 'l1', 'nada')
    expect(match).toBeNull()
  })
})

describe('getLabel', () => {
  const read = {
    format: 'mercadona-24',
    article: '03505',
    reduced: false,
    weight_g: 3206,
    price_per_kg_cents: 155,
    total_cents: 497,
    chain: 'Mercadona',
  }

  it('GET /chains/labels with the code and the store hint', async () => {
    mockFetch.mockReturnValue(mockResponse(read))
    const label = await getLabel(
      mockGetToken,
      '230035050320600155004972',
      'Mercadona Centro',
    )
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining(
        '/chains/labels?code=230035050320600155004972&store=Mercadona+Centro',
      ),
      expect.anything(),
    )
    expect(label).toEqual(read)
  })

  it('sends no store query without a hint', async () => {
    mockFetch.mockReturnValue(mockResponse(read))
    await getLabel(mockGetToken, '230035050320600155004972', null)
    expect(mockFetch.mock.calls[0][0]).toMatch(
      /\/chains\/labels\?code=230035050320600155004972$/,
    )
  })

  it('sends a QR link encoded, as one query value', async () => {
    mockFetch.mockReturnValue(mockResponse(read))
    await getLabel(mockGetToken, 'https://q.example/01/1?a=1&b=2', null)
    const url = new URL(mockFetch.mock.calls[0][0] as string)
    expect(url.searchParams.get('code')).toBe('https://q.example/01/1?a=1&b=2')
    expect(url.searchParams.has('b')).toBe(false)
  })

  it('answers null when the backend refuses the label', async () => {
    mockFetch.mockReturnValue(mockResponse('label_not_decoded', 404))
    expect(await getLabel(mockGetToken, '123', null)).toBeNull()
  })

  it('throws on any other failure', async () => {
    mockFetch.mockReturnValue(mockResponse('boom', 500))
    await expect(getLabel(mockGetToken, '123', null)).rejects.toMatchObject({
      status: 500,
    })
  })
})

describe('deleteList', () => {
  it('DELETE /lists/{id} returns null on 204', async () => {
    mockFetch.mockReturnValue(
      Promise.resolve({
        ok: true,
        status: 204,
        json: () => Promise.resolve(null),
        text: () => Promise.resolve(''),
      }),
    )
    const result = await deleteList(mockGetToken, 'l1')
    expect(result).toBeNull()
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/lists/l1'),
      expect.objectContaining({ method: 'DELETE' }),
    )
  })
})

describe('getInvitePreview', () => {
  it('GET /invites/:id — fetches without auth header', async () => {
    mockFetch.mockReturnValue(
      mockResponse({
        id: 'inv1',
        list_name: 'Compras',
        invited_by_name: 'Ana',
      }),
    )
    const result = await getInvitePreview('inv1')
    expect(result).toEqual({
      id: 'inv1',
      list_name: 'Compras',
      invited_by_name: 'Ana',
    })
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/invites/inv1'),
    )
    expect(mockFetch.mock.calls[0][1]).toBeUndefined()
  })

  it('throws ApiError on non-2xx', async () => {
    mockFetch.mockReturnValue(mockResponse('Not found', 404))
    await expect(getInvitePreview('bad-id')).rejects.toMatchObject({
      status: 404,
    })
  })
})

describe('acceptInvite', () => {
  it('POST /invites/:id/accept — sends auth header and returns list_id', async () => {
    mockFetch.mockReturnValue(mockResponse({ list_id: 'l1' }))
    const result = await acceptInvite(mockGetToken, 'inv1')
    expect(result).toEqual({ list_id: 'l1' })
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/invites/inv1/accept'),
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          Authorization: 'Bearer test-token',
        }),
      }),
    )
  })
})

describe('submitFeedback', () => {
  it('submitFeedback posts feedback payload', async () => {
    mockFetch.mockReturnValue(
      mockResponse({ id: 'fb-1', created_at: '2026-05-31T10:00:00' }),
    )

    const result = await submitFeedback(mockGetToken, {
      message: 'Great app',
      email: 'alice@example.com',
      source: 'manual',
    })

    expect(fetch).toHaveBeenCalledWith(
      `${BACKEND_URL}/feedback`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          message: 'Great app',
          email: 'alice@example.com',
          source: 'manual',
        }),
      }),
    )
    expect(result).toEqual({ id: 'fb-1', created_at: '2026-05-31T10:00:00' })
  })
})

describe('submitWaitlistSignup', () => {
  it('submits email and returns response on success', async () => {
    mockFetch.mockReturnValue(mockResponse({ status: 'ok' }))
    const result = await submitWaitlistSignup('test@example.com')
    expect(mockFetch).toHaveBeenCalledWith(
      `${BACKEND_URL}/waitlist`,
      expect.objectContaining({
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'test@example.com' }),
      }),
    )
    expect(result).toEqual({ status: 'ok' })
  })

  it('throws ApiError on non-2xx response', async () => {
    mockFetch.mockReturnValue(mockResponse('Error message', 400))
    await expect(submitWaitlistSignup('bad-email')).rejects.toThrow(ApiError)
  })
})

describe('shortcutFileUrl', () => {
  it('points at the backend shortcut download endpoint', () => {
    expect(shortcutFileUrl()).toContain('/shortcuts/cqs.shortcut')
  })
})

describe('issueApiKey', () => {
  it('POSTs to the issue endpoint and returns the plaintext key on first issuance', async () => {
    mockFetch.mockReturnValue(
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ key: 'cqs_abc123', created: true }),
        text: () => Promise.resolve(''),
      }),
    )
    const result = await issueApiKey(mockGetToken)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/account/api-key'),
      expect.objectContaining({ method: 'POST' }),
    )
    expect(result).toEqual({ key: 'cqs_abc123', created: true })
  })

  it('returns key=null, created=false when a key already exists', async () => {
    mockFetch.mockReturnValue(
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ key: null, created: false }),
        text: () => Promise.resolve(''),
      }),
    )
    const result = await issueApiKey(mockGetToken)
    expect(result).toEqual({ key: null, created: false })
  })
})

describe('regenerateApiKey', () => {
  it('POSTs to the regenerate endpoint and surfaces the plaintext key', async () => {
    mockFetch.mockReturnValue(
      Promise.resolve({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            key: 'cqs_abc123',
            regenerated_at: '2026-07-16T00:00:00',
          }),
        text: () => Promise.resolve(''),
      }),
    )
    const result = await regenerateApiKey(mockGetToken)
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/account/api-key/regenerate'),
      expect.objectContaining({ method: 'POST' }),
    )
    expect(result).toEqual({
      key: 'cqs_abc123',
      regenerated_at: '2026-07-16T00:00:00',
    })
  })
})

describe('getBarcode', () => {
  it('calls GET /barcode/{ean} without list_id when omitted', async () => {
    mockFetch.mockReturnValue(
      mockResponse({ ean: '8480000118325', name: 'Leche' }),
    )
    await getBarcode(mockGetToken, '8480000118325')
    const url = mockFetch.mock.calls[0][0] as string
    expect(url.endsWith('/barcode/8480000118325')).toBe(true)
  })

  it('passes list_id as a query parameter when given', async () => {
    mockFetch.mockReturnValue(
      mockResponse({ ean: '8480000118325', name: 'Leche', list_pack: null }),
    )
    await getBarcode(mockGetToken, '8480000118325', 'list-1')
    const url = mockFetch.mock.calls[0][0] as string
    expect(url.endsWith('/barcode/8480000118325?list_id=list-1')).toBe(true)
  })
})

describe('apiFetch — connectivity evidence', () => {
  beforeEach(() => {
    reportRequestOutcome(true)
  })

  it('a network failure flips the store offline', async () => {
    mockFetch.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await expect(getLists(mockGetToken)).rejects.toThrow()
    expect(isOnline()).toBe(false)
  })

  it('a non-network rejection is not offline evidence', async () => {
    mockFetch.mockRejectedValueOnce(new Error('boom'))
    await expect(getLists(mockGetToken)).rejects.toThrow()
    expect(isOnline()).toBe(true)
  })

  it('any response — even an error status — proves the server reachable', async () => {
    reportRequestOutcome(false)
    mockFetch.mockReturnValueOnce(mockResponse({ detail: 'boom' }, 500))
    await expect(getLists(mockGetToken)).rejects.toThrow()
    expect(isOnline()).toBe(true)
  })
})

describe('setClassifyConsent', () => {
  it('PUTs the choice to /users/me/classify-consent', async () => {
    mockFetch.mockReturnValue(mockResponse({}))
    await setClassifyConsent(mockGetToken, 'granted')
    expect(mockFetch).toHaveBeenCalledWith(
      `${BACKEND_URL}/users/me/classify-consent`,
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({ consent: 'granted' }),
      }),
    )
  })
})

describe('scanReceipt', () => {
  const photo = new File(['photo'], 'receipt.jpg', { type: 'image/jpeg' })

  it('posts the file as a form and lets the browser set its content type', async () => {
    mockFetch.mockReturnValueOnce(mockResponse({ scan_id: 's1' }))

    const result = await scanReceipt(mockGetToken, 'l1', photo, 'p1', 3)

    expect(result).toEqual({ scan_id: 's1' })
    const [url, init] = mockFetch.mock.calls.at(-1) as [string, RequestInit]
    expect(url).toBe(`${BACKEND_URL}/lists/l1/receipt-scans`)
    expect(init.method).toBe('POST')
    expect(init.headers).not.toHaveProperty('Content-Type')
    const body = init.body as FormData
    expect((body.get('file') as File).name).toBe('receipt.jpg')
    expect(body.get('purchase_id')).toBe('p1')
    expect(body.get('pages')).toBe('3')
  })

  it('leaves the purchase and the pages out when there are none', async () => {
    mockFetch.mockReturnValueOnce(mockResponse({ scan_id: 's1' }))

    await scanReceipt(mockGetToken, 'l1', photo, null, null)

    const init = mockFetch.mock.calls.at(-1)![1] as RequestInit
    expect((init.body as FormData).has('purchase_id')).toBe(false)
    expect((init.body as FormData).has('pages')).toBe(false)
  })
})
