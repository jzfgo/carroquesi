import { IDBFactory } from 'fake-indexeddb'
import 'fake-indexeddb/auto'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest'
import type { ListChanges, ListItem } from '../types'
import type * as ListCopyModule from './listCopy'
import type * as ListStoreModule from './listStore'

const line = (id: string, name = id) =>
  ({ id, list_id: 'l1', name, created_at: '2026-01-01T00:00:00Z' }) as ListItem

const answer = (
  cursor: string | null,
  change: Partial<ListChanges> = {},
): ListChanges => ({
  cursor,
  full: false,
  header: null,
  items: [],
  purchases: [],
  stores: [],
  members: [],
  deleted: {},
  ...change,
})

const whole = (cursor: string | null, change: Partial<ListChanges> = {}) =>
  answer(cursor, {
    full: true,
    header: { id: 'l1', name: 'Compra', emoji: null, owner_id: 'ana' },
    items: [line('leche'), line('pan')],
    ...change,
  })

let applyChanges: typeof ListCopyModule.applyChanges

async function openTab(): Promise<typeof ListStoreModule> {
  vi.resetModules()
  return import('./listStore')
}

type Tab = typeof ListStoreModule

async function save(
  tab: Tab,
  since: string | null,
  change: ListChanges,
  base: ListCopyModule.ListCopy | null = null,
  listId = 'l1',
) {
  const next = applyChanges(base, change)
  return { next, kept: await tab.listCopyWriter(listId)(since, change, next) }
}

const names = (copy: ListCopyModule.ListCopy | null) =>
  copy && [...copy.items.values()].map((i) => i.name)

const openVersion = (version: number) =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('cqs_lists', version)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

async function storedKeys() {
  const db = await openVersion(1)
  const keys = await Promise.all(
    [...db.objectStoreNames].map(
      (name) =>
        new Promise<IDBValidKey[]>((resolve) => {
          const request = db.transaction(name).objectStore(name).getAllKeys()
          request.onsuccess = () => resolve(request.result)
        }),
    ),
  )
  db.close()
  return keys.flat()
}

const persist = vi.fn(async () => true)

beforeEach(async () => {
  vi.stubGlobal('indexedDB', new IDBFactory())
  Object.defineProperty(navigator, 'storage', {
    value: { persist },
    configurable: true,
  })
  applyChanges = (await import('./listCopy')).applyChanges
})

afterEach(() => vi.unstubAllGlobals())

describe('the stored copy of a list', () => {
  it('comes back whole, with every kind of row', async () => {
    const tab = await openTab()
    const { next, kept } = await save(
      tab,
      null,
      whole('c1', {
        purchases: [{ id: 't1' }] as ListChanges['purchases'],
        stores: [{ store_key: 'lidl', display_name: 'Lidl' }],
        members: [{ user_id: 'ana' }] as ListChanges['members'],
      }),
    )
    expect(kept).toBe(next)
    expect(await (await openTab()).loadListCopy('l1')).toEqual(next)
  })

  it('gives its header alone, without reading the rows', async () => {
    const tab = await openTab()
    await save(tab, null, whole('c1'))
    const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll')
    onTestFinished(() => getAll.mockRestore())
    expect(await tab.loadListHeader('l1')).toEqual(whole('c1').header)
    expect(await tab.loadListHeader('never-read')).toBeNull()
    expect(getAll).not.toHaveBeenCalled()
  })

  it('is null for a list never read', async () => {
    const tab = await openTab()
    await save(tab, null, whole('c1'))
    expect(await tab.loadListCopy('l2')).toBeNull()
  })

  it('takes a delta: rows, deletions, header and cursor together', async () => {
    const tab = await openTab()
    const first = await save(
      tab,
      null,
      whole('c1', {
        purchases: [{ id: 't1' }, { id: 't2' }] as ListChanges['purchases'],
        members: [
          { user_id: 'ana' },
          { user_id: 'bea' },
        ] as ListChanges['members'],
      }),
    )
    const { next } = await save(
      tab,
      'c1',
      answer('c2', {
        items: [line('pan', 'Pan integral'), line('huevos')],
        deleted: { items: ['leche'], purchases: ['t1'], members: ['bea'] },
      }),
      first.next,
    )
    const stored = await tab.loadListCopy('l1')
    expect(stored).toEqual(next)
    expect(stored?.cursor).toBe('c2')
    expect(stored?.header?.name).toBe('Compra')
    expect(names(stored)?.toSorted()).toEqual(['Pan integral', 'huevos'])
    expect([...stored!.purchases.keys()]).toEqual(['t2'])
    expect([...stored!.members.keys()]).toEqual(['ana'])
  })

  it('a full answer leaves no old row behind, and no other list touched', async () => {
    const tab = await openTab()
    await save(tab, null, whole('c1'))
    await save(tab, null, whole('x1'), null, 'l10')
    await save(tab, null, whole('x1'), null, 'a0')
    await save(tab, 'c1', whole('c9', { items: [line('sal')] }))
    expect(names(await tab.loadListCopy('l1'))).toEqual(['sal'])
    expect(names(await tab.loadListCopy('l10'))).toEqual(['leche', 'pan'])
    expect(names(await tab.loadListCopy('a0'))).toEqual(['leche', 'pan'])
  })

  it('saves nothing at all when one row cannot be written', async () => {
    const tab = await openTab()
    const first = await save(tab, null, whole('c1'))
    const broken = { ...line('zumo'), run: () => undefined } as ListItem
    const { next, kept } = await save(
      tab,
      'c1',
      answer('c2', { items: [line('huevos'), broken] }),
      first.next,
    )
    expect(kept).toBe(next)
    expect(await tab.loadListCopy('l1')).toEqual(first.next)
  })

  it('stores a list whose log is empty', async () => {
    const tab = await openTab()
    await save(tab, null, whole(null))
    await save(tab, null, whole(null, { items: [line('sal')] }))
    expect(names(await tab.loadListCopy('l1'))).toEqual(['sal'])
  })
})

describe('two tabs', () => {
  it('a tab with an older cursor does not write over a newer copy', async () => {
    const [mine, theirs] = [await openTab(), await openTab()]
    const { next: base } = await save(mine, null, whole('c1'))
    const newer = await save(
      theirs,
      'c1',
      answer('c3', { items: [line('pan', 'de ellos')] }),
      base,
    )
    const { next, kept } = await save(
      mine,
      'c1',
      answer('c2', { items: [line('pan', 'mío')] }),
      base,
    )
    expect(kept).not.toBe(next)
    expect(kept).toEqual(newer.next)
    expect(await mine.loadListCopy('l1')).toEqual(newer.next)
  })

  it('a first download does not write over a copy that is already there', async () => {
    const [mine, theirs] = [await openTab(), await openTab()]
    const newer = await save(theirs, null, whole('c3'))
    const { kept } = await save(mine, null, whole('c2', { items: [] }))
    expect(kept).toEqual(newer.next)
  })

  it('keeps its own copy when the other tab stored the same cursor', async () => {
    const [mine, theirs] = [await openTab(), await openTab()]
    const { next: base } = await save(mine, null, whole('c1'))
    await save(theirs, 'c1', answer('c2'), base)
    const { next, kept } = await save(mine, 'c1', answer('c2'), base)
    expect(kept).toBe(next)
  })
})

describe('a confirmed line', () => {
  it('is stored, or removed, while the copy has not moved on', async () => {
    const tab = await openTab()
    await save(tab, null, whole('c1'))
    await tab.storeConfirmedLine('l1', 'c1', 'pan', line('pan', 'Pan nuevo'))
    await tab.storeConfirmedLine('l1', 'c1', 'leche', null)
    const stored = await tab.loadListCopy('l1')
    expect(names(stored)).toEqual(['Pan nuevo'])
    expect(stored?.cursor).toBe('c1')
  })

  it('is dropped once the copy moved on: it may be older than its row', async () => {
    const tab = await openTab()
    await save(tab, null, whole('c2'))
    await tab.storeConfirmedLine('l1', 'c1', 'pan', line('pan', 'Pan viejo'))
    expect(names(await tab.loadListCopy('l1'))).toEqual(['leche', 'pan'])
  })

  it('does not bring back a copy that is gone', async () => {
    const tab = await openTab()
    await tab.storeConfirmedLine('l1', null, 'pan', line('pan'))
    await save(tab, null, whole('c1', { items: [] }), null, 'l2')
    expect(await tab.loadListCopy('l1')).toBeNull()
  })
})

describe('cleaning up', () => {
  it('deletes the copy of one list', async () => {
    const tab = await openTab()
    await save(tab, null, whole('c1'))
    await save(tab, null, whole('x1'), null, 'l2')
    await tab.deleteListCopy('l1')
    expect(await tab.loadListCopy('l1')).toBeNull()
    expect(names(await tab.loadListCopy('l2'))).toEqual(['leche', 'pan'])
    expect(await storedKeys()).toEqual([
      'l2',
      ['l2', 'items', 'leche'],
      ['l2', 'items', 'pan'],
    ])
  })

  it('clears every list', async () => {
    const tab = await openTab()
    await save(tab, null, whole('c1'))
    await save(tab, null, whole('x1'), null, 'l2')
    await tab.clearListCopies()
    expect(await storedKeys()).toEqual([])
  })

  it.each(['clearListCopies', 'deleteListCopy'] as const)(
    'a read that started before %s saves nothing',
    async (cleanup) => {
      const tab = await openTab()
      const saveLate = tab.listCopyWriter('l1')
      await tab[cleanup]('l1')
      const change = whole('c1')
      const next = applyChanges(null, change)
      expect(await saveLate(null, change, next)).toBe(next)
      expect(await tab.loadListCopy('l1')).toBeNull()
    },
  )

  it('a cleanup that starts during a save still wins', async () => {
    const tab = await openTab()
    const change = whole('c1')
    const saving = tab.listCopyWriter('l1')(
      null,
      change,
      applyChanges(null, change),
    )
    await tab.clearListCopies()
    await saving
    expect(await tab.loadListCopy('l1')).toBeNull()
  })

  it('a change that lands after another tab cleaned up is not stored', async () => {
    const [mine, theirs] = [await openTab(), await openTab()]
    const { next: base } = await save(mine, null, whole('c1'))
    await theirs.clearListCopies()
    const { kept } = await save(mine, 'c1', answer('c2'), base)
    expect(kept).toBeNull()
    expect(await mine.loadListCopy('l1')).toBeNull()
  })
})

describe('the version of the copy', () => {
  it('drops the copies of an older version, and stores new ones', async () => {
    await save(await openTab(), null, whole('c1'))
    const open = indexedDB.open.bind(indexedDB)
    vi.spyOn(indexedDB, 'open').mockImplementation((name) => open(name, 2))
    const tab = await openTab()
    expect(await tab.loadListCopy('l1')).toBeNull()
    await save(tab, null, whole('c2', { items: [line('sal')] }))
    expect(names(await tab.loadListCopy('l1'))).toEqual(['sal'])
  })

  it('lets a newer tab upgrade, and then works with no copy', async () => {
    const tab = await openTab()
    const { next: base } = await save(tab, null, whole('c1'))
    const newer = await openVersion(99)
    expect(newer.version).toBe(99)
    const { next, kept } = await save(tab, 'c1', answer('c2'), base)
    expect(kept).toBe(next)
    expect(await tab.loadListCopy('l1')).toBeNull()
  })
})

describe('with no storage', () => {
  it('reads nothing and keeps the copy in memory', async () => {
    vi.stubGlobal('indexedDB', undefined)
    const tab = await openTab()
    expect(await tab.loadListCopy('l1')).toBeNull()
    const { next, kept } = await save(tab, null, whole('c1'))
    expect(kept).toBe(next)
    await expect(
      tab.storeConfirmedLine('l1', 'c1', 'pan', null),
    ).resolves.toBeUndefined()
    await expect(tab.clearListCopies()).resolves.toBeUndefined()
  })

  it('opens the database again after a failure', async () => {
    const tab = await openTab()
    const working = indexedDB
    vi.stubGlobal('indexedDB', undefined)
    await tab.loadListCopy('l1')
    vi.stubGlobal('indexedDB', working)
    await save(tab, null, whole('c1'))
    expect(names(await tab.loadListCopy('l1'))).toEqual(['leche', 'pan'])
  })
})

describe('a database that does not answer', () => {
  function holdNextOpen() {
    const real = indexedDB.open.bind(indexedDB)
    let release!: () => void
    const held = { result: undefined } as unknown as IDBOpenDBRequest
    vi.spyOn(indexedDB, 'open').mockImplementationOnce((name, version) => {
      release = () => {
        const request = real(name, version)
        const pass = (event: 'onupgradeneeded' | 'onsuccess') => () => {
          Object.assign(held, { result: request.result })
          held[event]?.({} as IDBVersionChangeEvent)
        }
        request.onupgradeneeded = pass('onupgradeneeded')
        request.onsuccess = pass('onsuccess')
      }
      return held
    })
    return () => release()
  }

  const fakeClock = () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    onTestFinished(() => void vi.useRealTimers())
  }

  it('stops waiting, and a save nobody waits for never lands', async () => {
    fakeClock()
    const release = holdNextOpen()
    const tab = await openTab()
    const loading = tab.loadListCopy('l1')
    const saving = save(tab, null, whole('c1'))
    const storing = tab.storeConfirmedLine('l1', 'c1', 'pan', null)
    await vi.advanceTimersByTimeAsync(1500)
    expect(await loading).toBeNull()
    const { next, kept } = await saving
    expect(kept).toBe(next)
    await storing

    release()
    expect(await tab.loadListCopy('l1')).toBeNull()
    expect(await storedKeys()).toEqual([])
    await save(tab, null, whole('c2'))
    expect((await tab.loadListCopy('l1'))?.cursor).toBe('c2')
  })

  it('still cleans up when it answers late', async () => {
    await save(await openTab(), null, whole('c1'))
    fakeClock()
    const release = holdNextOpen()
    const tab = await openTab()
    const cleaning = tab.clearListCopies()
    await vi.advanceTimersByTimeAsync(60_000)
    release()
    await cleaning
    expect(await storedKeys()).toEqual([])
  })

  it('gives up on a transaction that hangs, and undoes what it wrote', async () => {
    fakeClock()
    const tab = await openTab()
    const { next: base } = await save(tab, null, whole('c1'))
    const get = vi
      .spyOn(IDBObjectStore.prototype, 'get')
      .mockImplementationOnce(() => ({}) as IDBRequest)
    const abort = vi.spyOn(IDBTransaction.prototype, 'abort')
    onTestFinished(() => {
      get.mockRestore()
      abort.mockRestore()
    })
    const saving = save(tab, 'c1', answer('c2'), base)
    await vi.waitFor(() => expect(get).toHaveBeenCalled())
    await vi.advanceTimersByTimeAsync(1500)
    const { next, kept } = await saving
    expect(kept).toBe(next)
    expect(abort).toHaveBeenCalled()
    expect((await tab.loadListCopy('l1'))?.cursor).toBe('c1')
  })
})

describe('a connection that died with no event', () => {
  async function tabWithDeadConnection() {
    const tab = await openTab()
    await save(tab, null, whole('c1'))
    const transaction = vi
      .spyOn(IDBDatabase.prototype, 'transaction')
      .mockImplementationOnce(() => {
        throw new DOMException('closing', 'InvalidStateError')
      })
    onTestFinished(() => transaction.mockRestore())
    return tab
  }

  it('is opened again to read a copy', async () => {
    const tab = await tabWithDeadConnection()
    expect((await tab.loadListCopy('l1'))?.cursor).toBe('c1')
  })

  it('is opened again to clean up', async () => {
    const tab = await tabWithDeadConnection()
    await tab.clearListCopies()
    expect(await storedKeys()).toEqual([])
  })
})

describe('persistent storage', () => {
  it('is asked for once, when a list is stored for the first time', async () => {
    const tab = await openTab()
    const { next: base } = await save(tab, null, whole('c1'))
    expect(persist).toHaveBeenCalledTimes(1)
    await save(tab, 'c1', answer('c2'), base)
    expect(persist).toHaveBeenCalledTimes(1)
  })

  it('changes nothing when the browser says no or cannot', async () => {
    persist.mockRejectedValueOnce(new Error('no'))
    const tab = await openTab()
    await save(tab, null, whole('c1'))
    Object.defineProperty(navigator, 'storage', {
      value: undefined,
      configurable: true,
    })
    await save(tab, null, whole('x1'), null, 'l2')
    expect(await tab.loadListCopy('l1')).not.toBeNull()
    expect(await tab.loadListCopy('l2')).not.toBeNull()
  })
})
