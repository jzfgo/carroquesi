import type { ChainRead } from '../types'
import { getChains } from './api'
import snapshot from './chains.generated.json'
import { storeKey } from './storeKey'

let ownBrandStore = buildIndex(snapshot)
let weightStoreKeys = buildWeightKeys(snapshot)
let loading: Promise<void> | null = null

function buildWeightKeys(chains: ChainRead[]): Set<string> {
  return new Set(
    chains
      .filter((chain) => chain.reads_label_weight)
      .flatMap((chain) => chain.store_keys),
  )
}

function buildIndex(chains: ChainRead[]): Map<string, string> {
  return new Map(
    chains.flatMap((chain) =>
      chain.own_brands.map((brand) => [brand, chain.name] as const),
    ),
  )
}

export function loadChains(getToken: () => Promise<string>): Promise<void> {
  loading ??= getChains(getToken).then(
    (chains) => {
      ownBrandStore = buildIndex(chains)
      weightStoreKeys = buildWeightKeys(chains)
    },
    () => {
      loading = null
    },
  )
  return loading
}

export function lookupOwnBrandStore(brand: string | null): string | null {
  if (!brand) return null
  return ownBrandStore.get(brand.toLowerCase().trim()) ?? null
}

export function readsLabelWeight(store: string | null): boolean {
  return !!store && weightStoreKeys.has(storeKey(store))
}

export function withOwnBrandStore(
  brand: string | null,
  stores: string[],
): string[] {
  const store = lookupOwnBrandStore(brand)
  if (!store || stores.some((s) => storeKey(s) === storeKey(store))) {
    return stores
  }
  return [...stores, store]
}
