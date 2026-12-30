import type { ListChanges, ListItem } from '../types'
import { applyChanges, keyedRows, type ListCopy } from './listCopy'

const DATABASE = 'cqs_lists'
const COPY_VERSION = 1
const LISTS = 'lists'
const ROWS = 'rows'
const TIME_LIMIT_MS = 1500

type StoredList = Pick<ListCopy, 'cursor' | 'header'>
type Work<T> = (tx: IDBTransaction) => Promise<T>
type Kind = keyof ReturnType<typeof keyedRows>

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

async function begin(mode: IDBTransactionMode): Promise<IDBTransaction> {
  const db = await connect()
  try {
    return db.transaction([LISTS, ROWS], mode)
  } catch {
    connection = null
    return (await connect()).transaction([LISTS, ROWS], mode)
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
  mode: IDBTransactionMode,
  work: Work<T>,
): Promise<T> {
  return finish(await begin(mode), work)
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
    transact(mode, async (tx) => {
      if (isLate) throw new Error('nobody waits for this any more')
      started = tx
      return work(tx)
    })
      .then(resolve, reject)
      .finally(() => clearTimeout(timer))
  })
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
    return await transactInTime('readonly', (tx) => readCopy(tx, listId))
  } catch {
    return null
  }
}

export async function loadListHeader(
  listId: string,
): Promise<ListCopy['header']> {
  try {
    const stored = await transactInTime('readonly', (tx) =>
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
      return await transactInTime('readwrite', async (tx) => {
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
    await transactInTime('readwrite', async (tx) => {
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
