import type {
  BarcodeRead,
  CategoryRead,
  ChainRead,
  DueSuggestion,
  ElsewhereMatch,
  LabelRead,
  ListItem,
  ListUpdatedAt,
  PackSource,
  PriceEntry,
  PriceHistoryResponse,
  PurchaseCloseBody,
  PurchaseManualBody,
  PurchasePage,
  PurchasePatchBody,
  PurchaseRead,
  PurchaseSearchResults,
  ReceiptFileUrlResult,
  ReceiptPriceApplyResult,
  ReceiptPriceBatch,
  ReceiptScanRequest,
  ReceiptScanResult,
  ReceiptScanSummary,
  ReceiptThumbUrlResult,
  ReceiptUploadUrlRequest,
  ReceiptUploadUrlResult,
  ReportPref,
  Suggestion,
} from '../types'
import { reportRequestOutcome } from './connectivity'
import { BACKEND_URL, DEV_USER_ID } from './environment'
import type { PackFormat } from './itemCost'
import { isNetworkError } from './networkError'

const CLIENT_TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function apiFetch(
  getToken: () => Promise<string>,
  path: string,
  options: RequestInit = {},
): Promise<unknown> {
  const token = await getToken()
  let res: Response
  try {
    res = await fetch(`${BACKEND_URL}${path}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers as Record<string, string> | undefined),
        Authorization: `Bearer ${token}`,
        ...(CLIENT_TIMEZONE ? { 'X-Client-Timezone': CLIENT_TIMEZONE } : {}),
        ...(DEV_USER_ID ? { 'X-Dev-User-Id': DEV_USER_ID } : {}),
      },
    })
  } catch (err) {
    if (isNetworkError(err)) reportRequestOutcome(false)
    throw err
  }
  reportRequestOutcome(true)
  if (!res.ok) throw new ApiError(res.status, await res.text())
  if (res.status === 204) return null
  return res.json()
}

export function shortcutFileUrl(): string {
  return `${BACKEND_URL}/shortcuts/cqs.shortcut`
}

export function openShortcutImport(): void {
  window.location.href = shortcutFileUrl()
}

export function issueApiKey(
  getToken: () => Promise<string>,
): Promise<{ key: string | null; created: boolean }> {
  return apiFetch(getToken, '/account/api-key', {
    method: 'POST',
  }) as Promise<{ key: string | null; created: boolean }>
}

export function regenerateApiKey(
  getToken: () => Promise<string>,
): Promise<{ key: string; regenerated_at: string }> {
  return apiFetch(getToken, '/account/api-key/regenerate', {
    method: 'POST',
  }) as Promise<{ key: string; regenerated_at: string }>
}

export function syncUser(getToken: () => Promise<string>) {
  return apiFetch(getToken, '/auth/sync', { method: 'POST' })
}

export function getMe(getToken: () => Promise<string>) {
  return apiFetch(getToken, '/users/me')
}

export function setReceiptConsent(
  getToken: () => Promise<string>,
  consent: 'granted' | 'declined',
) {
  return apiFetch(getToken, '/users/me/receipt-consent', {
    method: 'PUT',
    body: JSON.stringify({ consent }),
  })
}

export function setClassifyConsent(
  getToken: () => Promise<string>,
  consent: 'granted' | 'declined',
) {
  return apiFetch(getToken, '/users/me/classify-consent', {
    method: 'PUT',
    body: JSON.stringify({ consent }),
  })
}

export function getLists(getToken: () => Promise<string>) {
  return apiFetch(getToken, '/lists')
}

export function getList(getToken: () => Promise<string>, listId: string) {
  return apiFetch(getToken, `/lists/${listId}`)
}

export function createList(
  getToken: () => Promise<string>,
  payload: { name: string; emoji: string },
  createKey: string,
) {
  return apiFetch(getToken, '/lists', {
    method: 'POST',
    headers: { 'Idempotency-Key': createKey },
    body: JSON.stringify(payload),
  })
}

export function updateList(
  getToken: () => Promise<string>,
  listId: string,
  patch: { name?: string; emoji?: string | null },
) {
  return apiFetch(getToken, `/lists/${listId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

export function deleteList(getToken: () => Promise<string>, listId: string) {
  return apiFetch(getToken, `/lists/${listId}`, { method: 'DELETE' })
}

export function setDefaultList(
  getToken: () => Promise<string>,
  listId: string,
) {
  return apiFetch(getToken, `/lists/${listId}/default`, { method: 'PUT' })
}

export function getReportPref(
  getToken: () => Promise<string>,
  listId: string,
): Promise<ReportPref> {
  return apiFetch(
    getToken,
    `/lists/${listId}/prefs/report`,
  ) as Promise<ReportPref>
}

export function setReportPref(
  getToken: () => Promise<string>,
  listId: string,
  enabled: boolean,
) {
  return apiFetch(getToken, `/lists/${listId}/prefs/report`, {
    method: 'PUT',
    body: JSON.stringify({ enabled }),
  })
}

export function getListItems(getToken: () => Promise<string>, listId: string) {
  return apiFetch(getToken, `/lists/${listId}/items`)
}

export function getListMembers(
  getToken: () => Promise<string>,
  listId: string,
) {
  return apiFetch(getToken, `/lists/${listId}/members`)
}

export function getListUpdatedAt(
  getToken: () => Promise<string>,
  listId: string,
): Promise<ListUpdatedAt> {
  return apiFetch(
    getToken,
    `/lists/${listId}/updated-at`,
  ) as Promise<ListUpdatedAt>
}

export function getListStores(getToken: () => Promise<string>, listId: string) {
  return apiFetch(getToken, `/lists/${listId}/stores`)
}

export function renameStore(
  getToken: () => Promise<string>,
  listId: string,
  storeKey: string,
  displayName: string,
) {
  return apiFetch(
    getToken,
    `/lists/${listId}/stores/${encodeURIComponent(storeKey)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ display_name: displayName }),
    },
  )
}

export function markListSeen(getToken: () => Promise<string>, listId: string) {
  return apiFetch(getToken, `/lists/${listId}/seen`, { method: 'POST' })
}

export function createItem(
  getToken: () => Promise<string>,
  listId: string,
  payload: {
    name: string
    quantity?: string | null
    brand?: string | null
    stores?: string[]
    ean?: string | null
    price?: number | null
    price_per?: 'KILOGRAM' | null
    price_store?: string | null
    pack?: PackFormat | null
  },
) {
  return apiFetch(getToken, `/lists/${listId}/items`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function updateItem(
  getToken: () => Promise<string>,
  listId: string,
  itemId: string,
  patch: Partial<{
    purchased: boolean
    name: string
    quantity: string | null
    purchased_quantity: string | null
    brand: string | null
    stores: string[]
    pack: PackFormat | null
    pack_source: PackSource
    undo_pack_from_name: boolean
    ean: string | null
    category: string
  }>,
): Promise<ListItem> {
  return apiFetch(getToken, `/lists/${listId}/items/${itemId}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  }) as Promise<ListItem>
}

export function deleteItem(
  getToken: () => Promise<string>,
  listId: string,
  itemId: string,
) {
  return apiFetch(getToken, `/lists/${listId}/items/${itemId}`, {
    method: 'DELETE',
  })
}

export async function getSuggestions(
  getToken: () => Promise<string>,
  q: string,
): Promise<Suggestion[]> {
  return apiFetch(
    getToken,
    `/suggestions?q=${encodeURIComponent(q)}`,
  ) as Promise<Suggestion[]>
}

export async function getDueSuggestions(
  getToken: () => Promise<string>,
  listId: string,
): Promise<DueSuggestion[]> {
  return apiFetch(getToken, `/lists/${listId}/due-suggestions`) as Promise<
    DueSuggestion[]
  >
}

export async function getBarcode(
  getToken: () => Promise<string>,
  ean: string,
  listId?: string,
): Promise<BarcodeRead> {
  const path = listId
    ? `/barcode/${ean}?${new URLSearchParams({ list_id: listId }).toString()}`
    : `/barcode/${ean}`
  return apiFetch(getToken, path) as Promise<BarcodeRead>
}

export function getCategories(
  getToken: () => Promise<string>,
): Promise<CategoryRead[]> {
  return apiFetch(getToken, '/categories') as Promise<CategoryRead[]>
}

export function getChains(
  getToken: () => Promise<string>,
): Promise<ChainRead[]> {
  return apiFetch(getToken, '/chains') as Promise<ChainRead[]>
}

export async function getLabel(
  getToken: () => Promise<string>,
  code: string,
  store: string | null,
): Promise<LabelRead | null> {
  const params = new URLSearchParams({ code })
  if (store) params.set('store', store)
  try {
    return (await apiFetch(
      getToken,
      `/chains/labels?${params.toString()}`,
    )) as LabelRead
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null
    throw err
  }
}

export function removeMember(
  getToken: () => Promise<string>,
  listId: string,
  userId: string,
) {
  return apiFetch(getToken, `/lists/${listId}/members/${userId}`, {
    method: 'DELETE',
  })
}

export function transferOwnership(
  getToken: () => Promise<string>,
  listId: string,
  userId: string,
) {
  return apiFetch(getToken, `/lists/${listId}/owner`, {
    method: 'PUT',
    body: JSON.stringify({ user_id: userId }),
  })
}

export function createOpenInvite(
  getToken: () => Promise<string>,
  listId: string,
) {
  return apiFetch(getToken, `/lists/${listId}/invites`, { method: 'POST' })
}

export async function getInvitePreview(inviteId: string): Promise<{
  id: string
  list_name: string
  list_emoji: string | null
  invited_by_name: string | null
}> {
  const res = await fetch(`${BACKEND_URL}/invites/${inviteId}`)
  if (!res.ok) throw new ApiError(res.status, await res.text())
  return res.json() as Promise<{
    id: string
    list_name: string
    list_emoji: string | null
    invited_by_name: string | null
  }>
}

export function acceptInvite(
  getToken: () => Promise<string>,
  inviteId: string,
): Promise<{ list_id: string }> {
  return apiFetch(getToken, `/invites/${inviteId}/accept`, {
    method: 'POST',
  }) as Promise<{ list_id: string }>
}

export function getPriceHistory(
  getToken: () => Promise<string>,
  listId: string,
  itemId: string,
): Promise<PriceHistoryResponse> {
  return apiFetch(
    getToken,
    `/lists/${listId}/items/${itemId}/prices`,
  ) as Promise<PriceHistoryResponse>
}

export function getPurchases(
  getToken: () => Promise<string>,
  listId: string,
  {
    offset = 0,
    limit = 20,
    includeItems = false,
  }: { offset?: number; limit?: number; includeItems?: boolean } = {},
): Promise<PurchasePage> {
  return apiFetch(
    getToken,
    `/lists/${listId}/purchases?offset=${offset}&limit=${limit}${
      includeItems ? '&include_items=true' : ''
    }`,
  ) as Promise<PurchasePage>
}

export function searchPurchases(
  getToken: () => Promise<string>,
  listId: string,
  q: string,
): Promise<PurchaseSearchResults> {
  return apiFetch(
    getToken,
    `/lists/${listId}/purchases/search?q=${encodeURIComponent(q)}`,
  ) as Promise<PurchaseSearchResults>
}

export function getPurchaseItems(
  getToken: () => Promise<string>,
  listId: string,
  purchaseId: string,
): Promise<ListItem[]> {
  return apiFetch(
    getToken,
    `/lists/${listId}/purchases/${purchaseId}/items`,
  ) as Promise<ListItem[]>
}

export function closePurchase(
  getToken: () => Promise<string>,
  listId: string,
  body: PurchaseCloseBody,
): Promise<PurchaseRead> {
  return apiFetch(getToken, `/lists/${listId}/purchases/close`, {
    method: 'POST',
    body: JSON.stringify(body),
  }) as Promise<PurchaseRead>
}

export function manualPurchase(
  getToken: () => Promise<string>,
  listId: string,
  body: PurchaseManualBody,
): Promise<PurchaseRead> {
  return apiFetch(getToken, `/lists/${listId}/purchases/manual`, {
    method: 'POST',
    body: JSON.stringify(body),
  }) as Promise<PurchaseRead>
}

export function patchPurchase(
  getToken: () => Promise<string>,
  listId: string,
  purchaseId: string,
  body: PurchasePatchBody,
): Promise<PurchaseRead> {
  return apiFetch(getToken, `/lists/${listId}/purchases/${purchaseId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  }) as Promise<PurchaseRead>
}

export function rebuyPurchaseItem(
  getToken: () => Promise<string>,
  listId: string,
  purchaseId: string,
  itemId: string,
): Promise<ListItem> {
  return apiFetch(
    getToken,
    `/lists/${listId}/purchases/${purchaseId}/items/${itemId}/rebuy`,
    { method: 'POST' },
  ) as Promise<ListItem>
}

export function getElsewhereMatch(
  getToken: () => Promise<string>,
  listId: string,
  name: string,
): Promise<ElsewhereMatch | null> {
  return apiFetch(
    getToken,
    `/lists/${listId}/items/elsewhere?name=${encodeURIComponent(name)}`,
  ) as Promise<ElsewhereMatch | null>
}

export function logPrice(
  getToken: () => Promise<string>,
  listId: string,
  itemId: string,
  payload: {
    amount: number
    price_per: 'KILOGRAM' | null
    store: string | null
  },
): Promise<PriceEntry> {
  return apiFetch(getToken, `/lists/${listId}/items/${itemId}/prices`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }) as Promise<PriceEntry>
}

export function updatePrice(
  getToken: () => Promise<string>,
  listId: string,
  itemId: string,
  payload: {
    amount: number
    price_per: 'KILOGRAM' | null
    store: string | null
  },
): Promise<PriceEntry> {
  return apiFetch(getToken, `/lists/${listId}/items/${itemId}/prices`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }) as Promise<PriceEntry>
}

export function submitParsedReceipt(
  getToken: () => Promise<string>,
  listId: string,
  body: ReceiptScanRequest,
): Promise<ReceiptScanResult> {
  return apiFetch(getToken, `/lists/${listId}/receipt`, {
    method: 'POST',
    body: JSON.stringify(body),
  }) as Promise<ReceiptScanResult>
}

export function submitReceiptPrices(
  getToken: () => Promise<string>,
  listId: string,
  batch: ReceiptPriceBatch,
): Promise<ReceiptPriceApplyResult> {
  return apiFetch(getToken, `/lists/${listId}/receipt-prices`, {
    method: 'POST',
    body: JSON.stringify(batch),
  }) as Promise<ReceiptPriceApplyResult>
}

export function createReceiptUploadUrl(
  getToken: () => Promise<string>,
  listId: string,
  scanId: string,
  body: ReceiptUploadUrlRequest,
): Promise<ReceiptUploadUrlResult> {
  return apiFetch(getToken, `/lists/${listId}/receipts/${scanId}/upload-url`, {
    method: 'POST',
    body: JSON.stringify(body),
  }) as Promise<ReceiptUploadUrlResult>
}

export function getReceiptFileUrl(
  getToken: () => Promise<string>,
  listId: string,
  scanId: string,
): Promise<ReceiptFileUrlResult> {
  return apiFetch(
    getToken,
    `/lists/${listId}/receipts/${scanId}/file-url`,
  ) as Promise<ReceiptFileUrlResult>
}

export function getReceiptThumbUrl(
  getToken: () => Promise<string>,
  listId: string,
  scanId: string,
): Promise<ReceiptThumbUrlResult> {
  return apiFetch(
    getToken,
    `/lists/${listId}/receipts/${scanId}/thumb-url`,
  ) as Promise<ReceiptThumbUrlResult>
}

export function getReceiptScans(
  getToken: () => Promise<string>,
  listId: string,
  purchaseId: string,
): Promise<ReceiptScanSummary[]> {
  return apiFetch(
    getToken,
    `/lists/${listId}/purchases/${purchaseId}/receipt-scans`,
  ) as Promise<ReceiptScanSummary[]>
}

export function registerPushToken(
  getToken: () => Promise<string>,
  token: string,
) {
  return apiFetch(getToken, '/notifications/tokens', {
    method: 'POST',
    body: JSON.stringify({ token }),
  })
}

export function deletePushToken(
  getToken: () => Promise<string>,
  token: string,
) {
  return apiFetch(getToken, '/notifications/tokens', {
    method: 'DELETE',
    body: JSON.stringify({ token }),
  })
}

export interface FeedbackPayload {
  message: string
  email?: string | null
  source?: 'manual'
}

interface FeedbackResponse {
  id: string
  created_at: string
}

export function submitFeedback(
  getToken: () => Promise<string>,
  payload: FeedbackPayload,
): Promise<FeedbackResponse> {
  return apiFetch(getToken, '/feedback', {
    method: 'POST',
    body: JSON.stringify(payload),
  }) as Promise<FeedbackResponse>
}

export function submitWaitlistSignup(email: string, inviteToken?: string) {
  return fetch(`${BACKEND_URL}/waitlist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email,
      ...(inviteToken ? { invite_token: inviteToken } : {}),
    }),
  }).then(async (res) => {
    if (!res.ok) throw new ApiError(res.status, await res.text())
    return res.json()
  })
}
