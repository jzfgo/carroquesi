import type { ListChanges, ListItem, PurchaseHeader } from '../types'
import { applyChanges, keyedRows, type ListCopy } from './listCopy'

const DATABASE = 'cqs_lists'
const COPY_VERSION = 2
const LISTS = 'lists'
const ROWS = 'rows'
const THUMBS = 'thumbs'
const LAST_USE = 'lastUse'
const TIME_LIMIT_MS = 1500
const THUMBS_CAP_BYTES = 10 * 1024 * 1024

type StoredList = Pick<ListCopy, 'cursor' | 'header'>
type Work<T> = (tx: IDBTransaction) => Promise<T>
type StoreName = typeof LISTS | typeof ROWS | typeof THUMBS
type Kind = keyof ReturnType<typeof keyedRows>

interface StoredThumb {
  bytes: ArrayBuffer
  type: string
  size: number
  usedAt: number
}

let connection: Promise<IDBDatabase> | null = null
let cleanups = 0

function connect(): Promise<IDBDatabase> {
  if (connection) return connection
  const opening = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DATABASE, COPY_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      for (const name of [...db.objectStoreNames]) db.deleteObjectStore(name)
      db.createObjectStore(LISTS)
      db.createObjectStore(ROWS)
      db.createObjectStore(THUMBS).createIndex(LAST_USE, ['usedAt', 'size'])
    }
    request.onsuccess = () => {
      const db = request.result
      db.onclose = () => {
        connection = null
      }
      db.onversionchange = () => {
        db.close()
        connection = null
      }
      resolve(db)
    }
    request.onerror = () => reject(request.error)
  })
  connection = opening
  opening.catch(() => {
    connection = null
  })
  return opening
}

function resultOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function endOf(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}

async function begin(
  stores: StoreName[],
  mode: IDBTransactionMode,
): Promise<IDBTransaction> {
  const db = await connect()
  try {
    return db.transaction(stores, mode)
  } catch {
    connection = null
    return (await connect()).transaction(stores, mode)
  }
}

async function finish<T>(tx: IDBTransaction, work: Work<T>): Promise<T> {
  const [result] = await Promise.all([
    work(tx).catch((err: unknown) => {
      tx.abort()
      throw err
    }),
    endOf(tx),
  ])
  return result
}

async function transact<T>(
  stores: StoreName[],
  mode: IDBTransactionMode,
  work: Work<T>,
): Promise<T> {
  return finish(await begin(stores, mode), work)
}

function giveUp(tx: IDBTransaction): void {
  connection = null
  try {
    tx.abort()
  } catch {
    return
  }
}

function transactInTime<T>(
  stores: StoreName[],
  mode: IDBTransactionMode,
  work: Work<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let started: IDBTransaction | null = null
    let isLate = false
    const timer = setTimeout(() => {
      isLate = true
      reject(new Error('the database did not answer in time'))
      if (started) giveUp(started)
    }, TIME_LIMIT_MS)
    transact(stores, mode, async (tx) => {
      if (isLate) throw new Error('nobody waits for this any more')
      started = tx
      return work(tx)
    })
      .then(resolve, reject)
      .finally(() => clearTimeout(timer))
  })
}

function keysOfList(listId: string): IDBKeyRange {
  return IDBKeyRange.bound([listId], [listId, []])
}

function rowsOfKind<K extends Kind>(
  tx: IDBTransaction,
  listId: string,
  kind: K,
): Promise<ListChanges[K]> {
  return resultOf(
    tx
      .objectStore(ROWS)
      .getAll(IDBKeyRange.bound([listId, kind], [listId, kind, []])),
  ) as Promise<ListChanges[K]>
}

function readStoredList(
  tx: IDBTransaction,
  listId: string,
): Promise<StoredList | undefined> {
  return resultOf<StoredList | undefined>(tx.objectStore(LISTS).get(listId))
}

async function readCopy(
  tx: IDBTransaction,
  listId: string,
): Promise<ListCopy | null> {
  const stored = await readStoredList(tx, listId)
  if (!stored) return null
  const [items, purchases, stores, members] = await Promise.all([
    rowsOfKind(tx, listId, 'items'),
    rowsOfKind(tx, listId, 'purchases'),
    rowsOfKind(tx, listId, 'stores'),
    rowsOfKind(tx, listId, 'members'),
  ])
  return applyChanges(null, {
    ...stored,
    full: true,
    items,
    purchases,
    stores,
    members,
    deleted: {},
  })
}

function writeChanges(
  tx: IDBTransaction,
  listId: string,
  answer: ListChanges,
  next: ListCopy,
): void {
  const rows = tx.objectStore(ROWS)
  if (answer.full) rows.delete(keysOfList(listId))
  for (const [kind, ids] of Object.entries(answer.deleted)) {
    for (const id of ids) rows.delete([listId, kind, id])
  }
  for (const [kind, entries] of Object.entries(keyedRows(answer))) {
    for (const [id, row] of entries) rows.put(row, [listId, kind, id])
  }
  const stored: StoredList = { cursor: next.cursor, header: next.header }
  tx.objectStore(LISTS).put(stored, listId)
}

function receiptsOf(purchases: Iterable<PurchaseHeader>) {
  return new Set([...purchases].map((purchase) => purchase.receipt?.scan_id))
}

async function dropUnlinkedThumbs(listId: string): Promise<void> {
  try {
    await transactInTime([ROWS, THUMBS], 'readwrite', async (tx) => {
      const thumbs = tx.objectStore(THUMBS)
      const [keys, purchases] = await Promise.all([
        resultOf(thumbs.getAllKeys(keysOfList(listId))),
        rowsOfKind(tx, listId, 'purchases'),
      ])
      const receipts = receiptsOf(purchases)
      for (const key of keys as [string, string][]) {
        if (!receipts.has(key[1])) thumbs.delete(key)
      }
    })
  } catch {
    return
  }
}

function dropLeastUsedThumbs(tx: IDBTransaction): void {
  const thumbs = tx.objectStore(THUMBS)
  const request = thumbs.index(LAST_USE).openKeyCursor(null, 'prev')
  let total = 0
  request.onsuccess = () => {
    const entry = request.result
    if (!entry) return
    const [, size] = entry.key as [number, number]
    total += size
    if (total > THUMBS_CAP_BYTES) thumbs.delete(entry.primaryKey)
    entry.continue()
  }
}

async function askToPersist(): Promise<void> {
  try {
    await navigator.storage.persist()
  } catch {
    return
  }
}

export async function loadListCopy(listId: string): Promise<ListCopy | null> {
  try {
    return await transactInTime([LISTS, ROWS], 'readonly', (tx) =>
      readCopy(tx, listId),
    )
  } catch {
    return null
  }
}

export async function loadListHeader(
  listId: string,
): Promise<ListCopy['header']> {
  try {
    const stored = await transactInTime([LISTS], 'readonly', (tx) =>
      readStoredList(tx, listId),
    )
    return stored?.header ?? null
  } catch {
    return null
  }
}

export function listCopyWriter(listId: string) {
  const cleanupsBefore = cleanups
  return async (
    since: string | null,
    answer: ListChanges,
    next: ListCopy,
  ): Promise<ListCopy | null> => {
    try {
      const kept = await transactInTime(
        [LISTS, ROWS],
        'readwrite',
        async (tx) => {
          if (cleanups !== cleanupsBefore) return next
          const stored = await readStoredList(tx, listId)
          if ((stored?.cursor ?? null) === since) {
            writeChanges(tx, listId, answer, next)
            if (!stored) void askToPersist()
            return next
          }
          return stored?.cursor === answer.cursor ? next : readCopy(tx, listId)
        },
      )
      void dropUnlinkedThumbs(listId)
      return kept
    } catch {
      return next
    }
  }
}

export async function storeConfirmedLine(
  listId: string,
  cursor: string | null,
  itemId: string,
  line: ListItem | null,
): Promise<void> {
  try {
    await transactInTime([LISTS, ROWS], 'readwrite', async (tx) => {
      const stored = await readStoredList(tx, listId)
      if (!stored || stored.cursor !== cursor) return
      const key = [listId, 'items', itemId]
      if (line) tx.objectStore(ROWS).put(line, key)
      else tx.objectStore(ROWS).delete(key)
    })
  } catch {
    return
  }
}

async function markThumbUsed(key: [string, string]): Promise<void> {
  try {
    await transactInTime([THUMBS], 'readwrite', async (tx) => {
      const thumbs = tx.objectStore(THUMBS)
      const stored = await resultOf<StoredThumb | undefined>(thumbs.get(key))
      if (stored) thumbs.put({ ...stored, usedAt: Date.now() }, key)
    })
  } catch {
    return
  }
}

export async function loadThumb(
  listId: string,
  scanId: string,
): Promise<Blob | null> {
  const key: [string, string] = [listId, scanId]
  try {
    const stored = await transactInTime([THUMBS], 'readonly', (tx) =>
      resultOf<StoredThumb | undefined>(tx.objectStore(THUMBS).get(key)),
    )
    if (!stored) return null
    void markThumbUsed(key)
    return new Blob([stored.bytes], { type: stored.type })
  } catch {
    return null
  }
}

export async function saveThumb(
  listId: string,
  scanId: string,
  thumb: Blob,
): Promise<void> {
  try {
    const bytes = await thumb.arrayBuffer()
    await transactInTime([ROWS, THUMBS], 'readwrite', async (tx) => {
      const purchases = await rowsOfKind(tx, listId, 'purchases')
      if (!receiptsOf(purchases).has(scanId)) return
      const stored: StoredThumb = {
        bytes,
        type: thumb.type,
        size: thumb.size,
        usedAt: Date.now(),
      }
      tx.objectStore(THUMBS).put(stored, [listId, scanId])
      dropLeastUsedThumbs(tx)
    })
  } catch {
    return
  }
}

async function cleanUp(work: (tx: IDBTransaction) => void): Promise<void> {
  cleanups += 1
  try {
    await transact([LISTS, ROWS, THUMBS], 'readwrite', async (tx) => work(tx))
  } catch {
    return
  }
}

export function deleteListCopy(listId: string): Promise<void> {
  return cleanUp((tx) => {
    tx.objectStore(LISTS).delete(listId)
    tx.objectStore(ROWS).delete(keysOfList(listId))
    tx.objectStore(THUMBS).delete(keysOfList(listId))
  })
}

export function clearListCopies(): Promise<void> {
  return cleanUp((tx) => {
    tx.objectStore(LISTS).clear()
    tx.objectStore(ROWS).clear()
    tx.objectStore(THUMBS).clear()
  })
}
