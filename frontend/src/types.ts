import type { components } from './apiSchema.generated'

type S = components['schemas']

export type ListItem = S['ItemRead']
export type PackSource = NonNullable<ListItem['pack_source']>
export type ApiList = S['ListRead']
export type BackendMember = S['MemberRead']
export type UserMe = Required<S['UserRead']>
export type ListStoreEntry = S['StoreRead']
export type ReportPref = S['ReportPref']
export type Suggestion = S['SuggestionRead']
export type DueSuggestion = S['DueSuggestionRead']
export type BarcodeRead = Required<S['BarcodeRead']>
export type CategoryRead = S['CategoryRead']
export type ChainRead = S['ChainRead']
export type LabelRead = S['LabelRead']
export type PriceEntry = Required<S['PriceEntry']>
export type PriceHistoryEntry = Required<S['PriceHistoryEntry']>
export type PriceHistoryResponse = Omit<
  S['PriceHistoryResponse'],
  'entries'
> & { entries: PriceHistoryEntry[] }
export type ListUpdatedAt = S['ListUpdatedAtRead']
export type PurchaseRead = Required<S['PurchaseRead']>
export type PurchaseSummary = Required<Omit<S['PurchaseSummary'], 'items'>> & {
  items: ListItem[] | null
}
export type PurchasePage = Required<Omit<S['PurchasePage'], 'purchases'>> & {
  purchases: PurchaseSummary[]
}
export type PurchaseSearchTrip = Required<
  Omit<S['PurchaseSearchTrip'], 'trip' | 'lines'>
> & { trip: PurchaseSummary; lines: ListItem[] }
export type PurchaseSearchResults = Required<
  Omit<S['PurchaseSearchResults'], 'results'>
> & { results: PurchaseSearchTrip[] }
export type ElsewhereMatch = S['ElsewhereMatchRead']
export type MatchedLine = Required<S['MatchedLine']>
export type UnmatchedLine = Required<S['UnmatchedLine']>
export type ReceiptScanResult = Required<
  Omit<S['ReceiptScanResult'], 'matched' | 'unmatched'>
> & { matched: MatchedLine[]; unmatched: UnmatchedLine[] }
export type ReceiptPriceApplyResult = S['ReceiptPriceApplyResult']
export type ReceiptScanSummary = S['ReceiptScanSummary']
export type ReceiptFileUrlResult = S['ReceiptFileUrlResult']
export type ReceiptThumbUrlResult = S['ReceiptThumbUrlResult']
export type ReceiptUploadUrlResult = S['ReceiptUploadUrlResult']

export type ParsedLine = S['ParsedLine']
export type ReceiptScanRequest = S['ReceiptScanRequest']
export type PricePatch = S['PricePatch']
export type NameMapping = S['NameMappingCreate']
export type NewPurchasedItem = S['NewPurchasedItem']
export type ReceiptPriceBatch = S['ReceiptPriceBatch']
export type ReceiptUploadUrlRequest = S['ReceiptUploadUrlRequest']
export type PurchaseLine = S['PurchaseLine']
export type PurchaseCloseBody = S['PurchaseCloseBody']
export type PurchaseManualBody = S['PurchaseManualBody']
export type PurchasePatchBody = S['PurchasePatchBody']

export type PriceType = ParsedLine['price_type']

export interface ParsedInput {
  name: string
  quantity: string | null
  brand: string | null
  stores: string[]
  ean?: string | null
  pack?: S['PackFormat'] | null
}

export interface Member {
  id: string
  displayName: string
  initial: string
  color: string
  photoUrl: string | null
}

export type TagField = 'brand' | 'quantity'
