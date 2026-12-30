import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ListChanges } from '../types'
import { getReceiptThumbUrl } from './api'
import { applyChanges } from './listCopy'
import { clearListCopies, listCopyWriter, loadThumb } from './listStore'
import { loadReceiptThumb } from './receiptThumb'

vi.mock('./api')

const SIGNED = 'https://storage.example/signed'
const getToken = async () => 't'
const request = vi.fn<typeof fetch>()

const answer = {
  cursor: 'c1',
  full: true,
  header: null,
  items: [],
  purchases: [{ id: 't1', receipt: { scan_id: 's1' } }],
  stores: [],
  members: [],
  deleted: {},
} as unknown as ListChanges

const load = () => loadReceiptThumb(getToken, 'l1', 's1')
const jpeg = () =>
  new Response('jpeg', { headers: { 'Content-Type': 'image/jpeg' } })
const isStored = async () => {
  await new Promise((resolve) => setTimeout(resolve, 20))
  return (await loadThumb('l1', 's1')) !== null
}

beforeEach(async () => {
  vi.stubGlobal('fetch', request)
  vi.mocked(getReceiptThumbUrl).mockResolvedValue({ url: SIGNED })
  await clearListCopies()
  await listCopyWriter('l1')(null, answer, applyChanges(null, answer))
})

describe('loadReceiptThumb', () => {
  it('downloads a miniature once, then shows it with no request, offline too', async () => {
    request.mockResolvedValueOnce(jpeg())
    const first = await load()
    expect(await (first as Blob).text()).toBe('jpeg')
    expect(getReceiptThumbUrl).toHaveBeenCalledWith(getToken, 'l1', 's1')
    expect(request).toHaveBeenCalledWith(SIGNED)
    await vi.waitFor(async () => expect(await isStored()).toBe(true))

    vi.mocked(getReceiptThumbUrl).mockRejectedValue(new TypeError('offline'))
    request.mockRejectedValue(new TypeError('offline'))
    const again = (await load()) as Blob
    expect(await again.text()).toBe('jpeg')
    expect(again.type).toBe('image/jpeg')
    expect(getReceiptThumbUrl).toHaveBeenCalledOnce()
    expect(request).toHaveBeenCalledOnce()
  })

  it.each([
    ['the bucket sends no CORS header', () => Promise.reject(new TypeError())],
    [
      'the bucket answers an error',
      async () => new Response('', { status: 403 }),
    ],
  ])('gives the URL when %s, and keeps nothing', async (_, respond) => {
    request.mockImplementationOnce(respond)
    expect(await load()).toBe(SIGNED)
    expect(await isStored()).toBe(false)
  })

  it('does not keep an answer that is not an image', async () => {
    const page = { headers: { 'Content-Type': 'text/html' } }
    request.mockResolvedValueOnce(new Response('<p>', page))
    await load()
    expect(await isStored()).toBe(false)
  })

  it('shows the miniature when it cannot be kept', async () => {
    vi.stubGlobal('indexedDB', undefined)
    request.mockResolvedValueOnce(jpeg())
    expect(await ((await load()) as Blob).text()).toBe('jpeg')
  })

  it('does not keep bytes that arrive after a cleanup', async () => {
    let arrive!: (answer: Response) => void
    request.mockReturnValueOnce(new Promise((resolve) => (arrive = resolve)))
    const loading = load()
    await vi.waitFor(() => expect(request).toHaveBeenCalled())
    await clearListCopies()
    arrive(jpeg())
    await loading
    expect(await isStored()).toBe(false)
  })

  it('fails when a miniature never seen has no URL', async () => {
    vi.mocked(getReceiptThumbUrl).mockRejectedValue(new TypeError('offline'))
    await expect(load()).rejects.toThrow('offline')
  })
})
