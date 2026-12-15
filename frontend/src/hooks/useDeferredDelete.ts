import { useCallback, useEffect, useRef, useState } from 'react'
import { isOnline } from '../lib/connectivity'
import type { ListItem } from '../types'

export const UNDO_DELETE_MS = 3000
export const COLLAPSE_DELETE_MS = 200

interface Entry {
  timer: number
  item: ListItem
  phase: 'pending' | 'collapsing'
}

interface Options {
  listId: string
  onCommit: (item: ListItem) => Promise<void> | void
  onOffline: () => void
  delayMs?: number
  collapseMs?: number
}

function addId(set: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(set)
  next.add(id)
  return next
}

function removeId(set: ReadonlySet<string>, id: string): Set<string> {
  if (!set.has(id)) return new Set(set)
  const next = new Set(set)
  next.delete(id)
  return next
}

export function useDeferredDelete({
  listId,
  onCommit,
  onOffline,
  delayMs = UNDO_DELETE_MS,
  collapseMs = COLLAPSE_DELETE_MS,
}: Options) {
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const [collapsingIds, setCollapsingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const [committingIds, setCommittingIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  )
  const entriesRef = useRef(new Map<string, Entry>())
  const onCommitRef = useRef(onCommit)
  const onOfflineRef = useRef(onOffline)
  useEffect(() => {
    onCommitRef.current = onCommit
    onOfflineRef.current = onOffline
  }, [onCommit, onOffline])

  const runCommit = useCallback((item: ListItem) => {
    if (!isOnline()) {
      onOfflineRef.current()
      return
    }
    setCommittingIds((prev) => addId(prev, item.id))
    void Promise.resolve(onCommitRef.current(item)).finally(() => {
      setCommittingIds((prev) => removeId(prev, item.id))
    })
  }, [])

  const schedule = useCallback(
    (item: ListItem): boolean => {
      if (!isOnline()) {
        onOfflineRef.current()
        return false
      }
      if (entriesRef.current.has(item.id)) return true
      const timer = window.setTimeout(() => {
        const entry = entriesRef.current.get(item.id)
        if (!entry || entry.phase !== 'pending') return
        if (!isOnline()) {
          entriesRef.current.delete(item.id)
          setPendingIds((prev) => removeId(prev, item.id))
          onOfflineRef.current()
          return
        }
        const reduced = window.matchMedia(
          '(prefers-reduced-motion: reduce)',
        ).matches
        if (collapseMs <= 0 || reduced) {
          entriesRef.current.delete(item.id)
          setPendingIds((prev) => removeId(prev, item.id))
          runCommit(entry.item)
          return
        }
        entry.phase = 'collapsing'
        setPendingIds((prev) => removeId(prev, item.id))
        setCollapsingIds((prev) => addId(prev, item.id))
        entry.timer = window.setTimeout(() => {
          const current = entriesRef.current.get(item.id)
          if (!current) return
          entriesRef.current.delete(item.id)
          setCollapsingIds((prev) => removeId(prev, item.id))
          runCommit(current.item)
        }, collapseMs)
      }, delayMs)
      entriesRef.current.set(item.id, { timer, item, phase: 'pending' })
      setPendingIds((prev) => addId(prev, item.id))
      return true
    },
    [collapseMs, delayMs, runCommit],
  )

  const undo = useCallback((itemId: string) => {
    const entry = entriesRef.current.get(itemId)
    if (!entry || entry.phase !== 'pending') return
    window.clearTimeout(entry.timer)
    entriesRef.current.delete(itemId)
    setPendingIds((prev) => removeId(prev, itemId))
  }, [])

  useEffect(() => {
    const entries = entriesRef.current
    return () => {
      if (entries.size === 0) return
      const pending = [...entries.values()]
      entries.clear()
      let offline = false
      for (const entry of pending) {
        window.clearTimeout(entry.timer)
        if (isOnline()) {
          void onCommitRef.current(entry.item)
        } else {
          offline = true
        }
      }
      if (offline) {
        onOfflineRef.current()
      }
      setPendingIds(new Set())
      setCollapsingIds(new Set())
      setCommittingIds(new Set())
    }
  }, [listId])

  return {
    pendingIds,
    collapsingIds,
    committingIds,
    schedule,
    undo,
  }
}
