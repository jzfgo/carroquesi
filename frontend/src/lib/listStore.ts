import type { ListChanges, ListItem } from '../types'
import { applyChanges, keyedRows, type ListCopy } from './listCopy'

const DATABASE = 'cqs_lists'
const COPY_VERSION = 1
const LISTS = 'lists'
const ROWS = 'rows'

type StoredList = Pick<ListCopy, 'cursor' | 'header'>
type Kind = keyof ReturnType<typeof keyedRows>

let connection: Promise<IDBDatabase> | null = null
let cleanups = 0

function connect(): Promise<IDBDatabase> {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, COPY_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      for (const name of [...db.objectStoreNames]) db.deleteObjectStore(name)
      db.createObjectStore(LISTS)
      db.createObjectStore(ROWS)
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
    request.onblocked = () => reject(new Error('blocked by another tab'))
  })
  return connection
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

async function transact<T>(
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T>,
): Promise<T> {
  try {
    const db = await connect()
    const tx = db.transaction([LISTS, ROWS], mode)
    const [result] = await Promise.all([
      work(tx).catch((err: unknown) => {
        tx.abort()
        throw err
      }),
      endOf(tx),
    ])
    return result
  } catch (err) {
    connection = null
    throw err
  }
}

function rowsOfList(listId: string): IDBKeyRange {
  return IDBKeyRange.bound([listId], [listId, []])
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
  const read = <K extends Kind>(kind: K) =>
    resultOf<ListChanges[K]>(
      tx
        .objectStore(ROWS)
        .getAll(
          IDBKeyRange.bound([listId, kind], [listId, kind, []]),
        ) as IDBRequest<ListChanges[K]>,
    )
  const [items, purchases, stores, members] = await Promise.all([
    read('items'),
    read('purchases'),
    read('stores'),
    read('members'),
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
  if (answer.full) rows.delete(rowsOfList(listId))
  for (const [kind, ids] of Object.entries(answer.deleted)) {
    for (const id of ids) rows.delete([listId, kind, id])
  }
  for (const [kind, entries] of Object.entries(keyedRows(answer))) {
    for (const [id, row] of entries) rows.put(row, [listId, kind, id])
  }
  const stored: StoredList = { cursor: next.cursor, header: next.header }
  tx.objectStore(LISTS).put(stored, listId)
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
    return await transact('readonly', (tx) => readCopy(tx, listId))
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
      return await transact('readwrite', async (tx) => {
        if (cleanups !== cleanupsBefore) return next
        const stored = await readStoredList(tx, listId)
        if ((stored?.cursor ?? null) === since) {
          writeChanges(tx, listId, answer, next)
          if (!stored) void askToPersist()
          return next
        }
        return stored?.cursor === answer.cursor ? next : readCopy(tx, listId)
      })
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
    await transact('readwrite', async (tx) => {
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

async function cleanUp(work: (tx: IDBTransaction) => void): Promise<void> {
  cleanups += 1
  try {
    await transact('readwrite', async (tx) => work(tx))
  } catch {
    return
  }
}

export function deleteListCopy(listId: string): Promise<void> {
  return cleanUp((tx) => {
    tx.objectStore(LISTS).delete(listId)
    tx.objectStore(ROWS).delete(rowsOfList(listId))
  })
}

export function clearListCopies(): Promise<void> {
  return cleanUp((tx) => {
    tx.objectStore(LISTS).clear()
    tx.objectStore(ROWS).clear()
  })
}
