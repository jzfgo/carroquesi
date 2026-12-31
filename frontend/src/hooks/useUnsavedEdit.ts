import { useState } from 'react'

export function useUnsavedEdit<T>(listId: string, saved: T) {
  const [edit, setEdit] = useState<{ listId: string; value: T } | null>(null)

  const saveEdit = async (value: T, save: () => Promise<void>) => {
    const own = { listId, value }
    setEdit(own)
    try {
      await save()
    } finally {
      setEdit((current) => (current === own ? null : current))
    }
  }

  return [edit?.listId === listId ? edit.value : saved, saveEdit] as const
}
