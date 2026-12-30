import type {
  BackendMember,
  ListChanges,
  ListItem,
  ListStoreEntry,
} from '../types'
import { compareServerInstants, parseServerInstant } from './serverInstant'

type PurchaseHeader = ListChanges['purchases'][number]

export interface ListCopy {
  cursor: string | null
  header: ListChanges['header']
  items: Map<string, ListItem>
  purchases: Map<string, PurchaseHeader>
  stores: Map<string, ListStoreEntry>
  members: Map<string, BackendMember>
}

function keyed<T>(rows: T[], keyOf: (row: T) => string): [string, T][] {
  return rows.map((row) => [keyOf(row), row])
}

export function keyedRows(answer: ListChanges) {
  return {
    items: keyed(answer.items, (row) => row.id),
    purchases: keyed(answer.purchases, (row) => row.id),
    stores: keyed(answer.stores, (row) => row.store_key),
    members: keyed(answer.members, (row) => row.user_id),
  }
}

function merged<T>(
  old: Map<string, T> | undefined,
  rows: [string, T][],
  deleted: string[] = [],
): Map<string, T> {
  const next = new Map(old)
  for (const id of deleted) next.delete(id)
  for (const [id, row] of rows) next.set(id, row)
  return next
}

export function applyChanges(
  copy: ListCopy | null,
  answer: ListChanges,
): ListCopy {
  const old = answer.full ? null : copy
  const rows = keyedRows(answer)
  const { deleted } = answer
  return {
    cursor: answer.cursor,
    header: answer.header ?? old?.header ?? null,
    items: merged(old?.items, rows.items, deleted.items),
    purchases: merged(old?.purchases, rows.purchases, deleted.purchases),
    stores: merged(old?.stores, rows.stores),
    members: merged(old?.members, rows.members, deleted.members),
  }
}

const compareIds = (a: string, b: string) => (a < b ? -1 : 1)

export function linesOf(copy: ListCopy): ListItem[] {
  return [...copy.items.values()]
    .map((item) => ({
      item,
      bought: item.purchased_at
        ? parseServerInstant(item.purchased_at).getTime()
        : Number.MAX_SAFE_INTEGER,
      created: parseServerInstant(item.created_at).getTime(),
    }))
    .sort(
      (a, b) =>
        b.bought - a.bought ||
        a.created - b.created ||
        compareIds(a.item.id, b.item.id),
    )
    .map(({ item }) => item)
}

export function storesOf(copy: ListCopy): ListStoreEntry[] {
  return [...copy.stores.values()].sort((a, b) =>
    a.display_name.localeCompare(b.display_name, 'es'),
  )
}

export function membersOf(copy: ListCopy): BackendMember[] {
  return [...copy.members.values()].sort(
    (a, b) =>
      compareServerInstants(a.created_at, b.created_at) ||
      compareIds(a.user_id, b.user_id),
  )
}
