import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ApiError,
  createItem,
  deleteItem,
  getListChanges,
  rebuyPurchaseItem,
  updateItem,
} from '../lib/api'
import { AVATAR_COLORS } from '../lib/avatarColors'
import { categoryName } from '../lib/categories'
import { isOnline } from '../lib/connectivity'
import { foldText } from '../lib/foldText'
import { isTripOpen } from '../lib/isTripOpen'
import {
  applyChanges,
  linesOf,
  membersOf,
  storesOf,
  type ListCopy,
} from '../lib/listCopy'
import {
  listCopyWriter,
  loadListCopy,
  storeConfirmedLine,
} from '../lib/listStore'
import { withOwnBrandStore } from '../lib/ownBrands'
import { reconcileItems } from '../lib/reconcileItems'
import { parseServerInstant } from '../lib/serverInstant'
import { storeKey } from '../lib/storeKey'
import type {
  BackendMember,
  ListItem,
  ListStoreEntry,
  Member,
  ParsedInput,
} from '../types'
import type { TripStack } from './useStack'

const DUPLICATE_TOAST = 'Ya está en la lista'
const OFFLINE_TOAST = 'Sin conexión'
const POLL_MS = 5000
const STUCK_SYNC_MS = 30 * 1000
const UNPURCHASE_GRACE_MS = 15 * 60 * 1000

type Status = 'loading' | 'error' | 'success'

function withPatch(
  item: ListItem,
  patch: Parameters<typeof updateItem>[3],
): ListItem {
  const { category, ...fields } = patch
  const next = { ...item, ...fields } as ListItem
  if (fields.price !== undefined) next.price_before = null
  if (fields.price === null) next.price_store = null
  if (category === undefined) return next
  const name =
    category === item.category?.id ? item.category.name : categoryName(category)
  return {
    ...next,
    category: { id: category, name: name ?? category },
    category_source: 'typed',
  }
}

function insertPending(items: ListItem[], added: ListItem): ListItem[] {
  const firstPurchasedIdx = items.findIndex((i) => i.purchased)
  if (firstPurchasedIdx === -1) return [...items, added]
  return [
    ...items.slice(0, firstPurchasedIdx),
    added,
    ...items.slice(firstPurchasedIdx),
  ]
}

function toMember(m: BackendMember, index: number): Member {
  return {
    id: m.user_id,
    displayName: m.display_name,
    initial: m.display_name ? m.display_name[0].toUpperCase() : '?',
    color: AVATAR_COLORS[index % AVATAR_COLORS.length],
    photoUrl: m.photo_url,
  }
}

export function useListItems(
  listId: string,
  getToken: () => Promise<string>,
  showToast: (msg: string) => void,
  onListSuspect?: () => void,
  stack?: Pick<TripStack, 'refresh' | 'needsRefresh'>,
) {
  const refreshStack = stack?.refresh
  const stackNeedsRefresh = stack?.needsRefresh
  const [status, setStatus] = useState<Status>('loading')
  const [items, setItems] = useState<ListItem[]>([])
  const [members, setMembers] = useState<Map<string, Member>>(new Map())
  const [storeEntries, setStoreEntries] = useState<ListStoreEntry[]>([])
  const itemsRef = useRef<ListItem[]>(items)
  useEffect(() => {
    itemsRef.current = items
  }, [items])

  const copy = useRef<ListCopy | null>(null)
  const writeClock = useRef(0)
  const writtenAt = useRef(new Map<string, number>())
  const screenIsBehind = useRef(false)
  const stackWanted = useRef(0)
  const stackRead = useRef(0)
  const openListId = useRef(listId)
  const readSeq = useRef(0)
  const appliedRead = useRef(0)
  const runningReads = useRef<{ listId: string; startedAt: number }[]>([])

  const suspectListGone = useCallback(
    (err: unknown) => {
      if (
        err instanceof ApiError &&
        (err.status === 403 || err.status === 404)
      ) {
        onListSuspect?.()
      }
    },
    [onListSuspect],
  )

  const startWrite = useCallback(
    (...itemIds: string[]) => {
      for (const id of itemIds) {
        writtenAt.current.set(`${listId}:${id}`, Infinity)
      }
      const cursor = copy.current?.cursor ?? null
      return (itemId: string, line: ListItem | null) =>
        void storeConfirmedLine(listId, cursor, itemId, line)
    },
    [listId],
  )

  const settleWrite = useCallback(
    (...itemIds: string[]) => {
      writeClock.current += 1
      for (const id of itemIds) {
        writtenAt.current.set(`${listId}:${id}`, writeClock.current)
      }
      screenIsBehind.current = true
    },
    [listId],
  )

  const paint = useCallback(
    (painted: ListCopy, readStartedAt: number) => {
      const lines = linesOf(painted)
      setItems((prev) =>
        reconcileItems(
          lines,
          prev,
          (id) =>
            (writtenAt.current.get(`${listId}:${id}`) ?? 0) > readStartedAt,
        ),
      )
      setMembers(
        new Map(membersOf(painted).map((m, i) => [m.user_id, toMember(m, i)])),
      )
      setStoreEntries(storesOf(painted))
      setStatus('success')
    },
    [listId],
  )

  const readChanges = useCallback(async (): Promise<boolean> => {
    const read = ++readSeq.current
    const startedAt = writeClock.current
    const base = copy.current
    const since = base?.cursor ?? null
    const saveCopy = listCopyWriter(listId)
    const isStale = () =>
      openListId.current !== listId || read < appliedRead.current

    const answer = await getListChanges(getToken, listId, since)
    if (isStale()) return false
    appliedRead.current = read
    const changed = answer.cursor !== since
    if (!changed && !answer.full && !screenIsBehind.current) return false

    const next = applyChanges(base, answer)
    const racedAWrite = [...writtenAt.current.values()].some(
      (at) => at > startedAt,
    )
    paint(next, startedAt)
    screenIsBehind.current = racedAWrite
    if (racedAWrite) return changed

    const kept = await saveCopy(since, answer, next)
    if (!isStale()) {
      copy.current = kept
      if (kept !== next) {
        screenIsBehind.current = true
        stackWanted.current += 1
      }
    }
    return changed
  }, [listId, getToken, paint])

  const trackRead = useCallback(
    async (work: () => Promise<void>) => {
      const run = { listId, startedAt: Date.now() }
      runningReads.current.push(run)
      try {
        await work()
      } finally {
        runningReads.current = runningReads.current.filter((r) => r !== run)
      }
    },
    [listId],
  )

  const openList = useCallback(
    () =>
      trackRead(async () => {
        const startedAt = writeClock.current
        const appliedBefore = appliedRead.current
        const nothingReadYet = () =>
          openListId.current === listId && appliedRead.current === appliedBefore
        copy.current = null
        setStatus('loading')
        const stored = await loadListCopy(listId)
        if (stored && nothingReadYet()) {
          copy.current = stored
          paint(stored, startedAt)
        }
        try {
          await readChanges()
        } catch (err) {
          if (!stored && nothingReadYet()) setStatus('error')
          suspectListGone(err)
        }
      }),
    [listId, paint, readChanges, trackRead, suspectListGone],
  )

  useEffect(() => {
    openListId.current = listId
    void openList()
  }, [listId, openList])

  const retry = useCallback(() => {
    void openList()
    refreshStack?.().catch(() => undefined)
  }, [openList, refreshStack])

  const sync = useCallback(
    async (force: boolean) => {
      const isReading = runningReads.current.some(
        (r) => r.listId === listId && Date.now() - r.startedAt < STUCK_SYNC_MS,
      )
      if (!force && isReading) return
      await trackRead(async () => {
        try {
          if (force) stackWanted.current += 1
          if (await readChanges()) stackWanted.current += 1
          const wanted = stackWanted.current
          if (stackRead.current >= wanted && !stackNeedsRefresh?.()) return
          await refreshStack?.()
          stackRead.current = Math.max(stackRead.current, wanted)
        } catch (err) {
          suspectListGone(err)
        }
      })
    },
    [
      listId,
      readChanges,
      trackRead,
      suspectListGone,
      refreshStack,
      stackNeedsRefresh,
    ],
  )

  const refresh = useCallback(() => sync(true), [sync])

  useEffect(() => {
    const poll = () => {
      if (document.visibilityState === 'hidden') return
      void sync(false)
    }

    const id = setInterval(poll, POLL_MS)
    document.addEventListener('visibilitychange', poll)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [sync])

  const togglePurchased = useCallback(
    async (itemId: string) => {
      if (!isOnline()) {
        showToast(OFFLINE_TOAST)
        return
      }
      const snapshot = itemsRef.current
      const targetItem = snapshot.find((i) => i.id === itemId)
      const prevPurchased = targetItem?.purchased ?? false

      if (prevPurchased && targetItem?.purchased_at) {
        const writtenAt = parseServerInstant(targetItem.updated_at).getTime()
        const withinGrace = Date.now() - writtenAt <= UNPURCHASE_GRACE_MS
        if (!isTripOpen(targetItem.purchase_ends_at) && !withinGrace) {
          showToast('No se puede desmarcar un producto comprado en otro día')
          return
        }
      }

      const nowStr = !prevPurchased ? new Date().toISOString() : null
      setItems(
        snapshot.map((i) =>
          i.id === itemId
            ? {
                ...i,
                purchased: !prevPurchased,
                purchased_at: nowStr,
              }
            : i,
        ),
      )
      const storeAnswer = startWrite(itemId)
      try {
        const saved = await updateItem(getToken, listId, itemId, {
          purchased: !prevPurchased,
        })
        storeAnswer(itemId, saved)
      } catch (err) {
        setItems(snapshot)
        showToast('No se pudo actualizar el producto')
        suspectListGone(err)
      } finally {
        settleWrite(itemId)
      }
    },
    [getToken, listId, showToast, startWrite, settleWrite, suspectListGone],
  )

  const addItem = useCallback(
    async (parsed: ParsedInput): Promise<ListItem | null> => {
      if (!isOnline()) {
        showToast(OFFLINE_TOAST)
        return null
      }
      const dupKey = (name: string) =>
        foldText(name).replace(/\s+/g, ' ').trim()
      const nameKey = dupKey(parsed.name)
      const isDuplicate = itemsRef.current.some(
        (i) =>
          !i.purchased &&
          (dupKey(i.name) === nameKey ||
            (parsed.ean != null && i.ean === parsed.ean)),
      )
      if (isDuplicate) {
        showToast(DUPLICATE_TOAST)
        return null
      }
      const tempId = `tmp-${Date.now()}`
      const temp: ListItem = {
        id: tempId,
        list_id: listId,
        name: parsed.name,
        quantity: parsed.quantity,
        purchased_quantity: null,
        brand: parsed.brand,
        stores: parsed.stores,
        purchased: false,
        purchased_at: null,
        purchase_has_receipt: false,
        bought_by_weight: false,
        purchase_ends_at: null,
        ean: parsed.ean ?? null,
        pack: parsed.pack ?? null,
        price: null,
        price_per: null,
        price_store: null,
        added_by: '',
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      setItems((prev) => insertPending(prev, temp))
      const storeAnswer = startWrite(tempId)
      try {
        const created = (await createItem(getToken, listId, {
          name: parsed.name,
          quantity: parsed.quantity,
          brand: parsed.brand,
          stores: parsed.stores,
          ean: parsed.ean ?? null,
          pack: parsed.pack ?? null,
          price: null,
          price_per: null,
          price_store: null,
        })) as ListItem
        setItems((prev) =>
          prev
            .filter((i) => i.id !== created.id)
            .map((i) => (i.id === tempId ? created : i)),
        )
        storeAnswer(created.id, created)
        settleWrite(tempId, created.id)
        return created
      } catch (err) {
        setItems((prev) => prev.filter((i) => i.id !== tempId))
        if (err instanceof ApiError && err.status === 409) {
          showToast(DUPLICATE_TOAST)
        } else {
          showToast('No se pudo añadir el producto')
        }
        suspectListGone(err)
        settleWrite(tempId)
        return null
      }
    },
    [getToken, listId, showToast, startWrite, settleWrite, suspectListGone],
  )

  const rebuyItem = useCallback(
    async (purchaseId: string, itemId: string) => {
      if (!isOnline()) {
        showToast(OFFLINE_TOAST)
        return
      }
      const storeAnswer = startWrite()
      try {
        const line = await rebuyPurchaseItem(
          getToken,
          listId,
          purchaseId,
          itemId,
        )
        storeAnswer(line.id, line)
        if (openListId.current !== listId) return
        setItems((prev) =>
          prev.some((i) => i.id === line.id)
            ? prev.map((i) => (i.id === line.id ? line : i))
            : insertPending(prev, line),
        )
        settleWrite(line.id)
      } catch (err) {
        showToast('No se pudo volver a comprar')
        suspectListGone(err)
      }
    },
    [getToken, listId, showToast, startWrite, settleWrite, suspectListGone],
  )

  const correctItem = useCallback(
    async (itemId: string, patch: Parameters<typeof updateItem>[3]) => {
      if (!isOnline()) {
        showToast(OFFLINE_TOAST)
        return null
      }
      const snapshot = itemsRef.current
      const current = snapshot.find((i) => i.id === itemId)
      if (patch.brand && current) {
        const base = patch.stores ?? current.stores
        const stores = withOwnBrandStore(patch.brand, base)
        if (stores !== base) patch = { ...patch, stores }
      }
      setItems(snapshot.map((i) => (i.id === itemId ? withPatch(i, patch) : i)))
      const storeAnswer = startWrite(itemId)
      try {
        const saved = await updateItem(getToken, listId, itemId, patch)
        storeAnswer(itemId, saved)
        setItems((prev) => prev.map((i) => (i.id === itemId ? saved : i)))
        return saved
      } catch (err) {
        setItems(snapshot)
        showToast('No se pudo actualizar el producto')
        suspectListGone(err)
        return null
      } finally {
        settleWrite(itemId)
      }
    },
    [getToken, listId, showToast, startWrite, settleWrite, suspectListGone],
  )

  const removeItem = useCallback(
    async (itemId: string) => {
      if (!isOnline()) {
        showToast(OFFLINE_TOAST)
        return
      }
      const snapshot = itemsRef.current
      setItems((prev) => prev.filter((i) => i.id !== itemId))
      const storeAnswer = startWrite(itemId)
      try {
        await deleteItem(getToken, listId, itemId)
        storeAnswer(itemId, null)
      } catch (err) {
        setItems(snapshot)
        showToast('No se pudo eliminar el producto')
        suspectListGone(err)
      } finally {
        settleWrite(itemId)
      }
    },
    [getToken, listId, showToast, startWrite, settleWrite, suspectListGone],
  )

  const displayStore = useMemo(() => {
    const byKey = new Map(
      storeEntries.map((e) => [e.store_key, e.display_name]),
    )
    return (raw: string) => byKey.get(storeKey(raw)) ?? raw
  }, [storeEntries])

  const applyStoreRename = useCallback(
    (renamedKey: string, displayName: string) => {
      setStoreEntries((prev) =>
        prev.map((e) =>
          e.store_key === renamedKey ? { ...e, display_name: displayName } : e,
        ),
      )
      screenIsBehind.current = true
    },
    [],
  )

  return {
    status,
    items,
    members,
    storeEntries,
    displayStore,
    applyStoreRename,
    togglePurchased,
    addItem,
    correctItem,
    removeItem,
    rebuyItem,
    retry,
    refresh,
  }
}
