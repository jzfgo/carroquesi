import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { useOnline } from '../hooks/useOnline'
import { usePageTitle } from '../hooks/usePageTitle'
import { ApiError, getList } from '../lib/api'
import { loadDashboardCache } from '../lib/dashboardCache'
import type { ArchiveNotice } from '../lib/listArchive'
import { deleteListCopy, loadListHeader } from '../lib/listStore'
import { isNetworkError } from '../lib/networkError'
import type { ApiList } from '../types'
import { ListScreen } from './ListScreen'

type OpenList = Pick<
  ApiList,
  'id' | 'name' | 'emoji' | 'owner_id' | 'is_default' | 'archived_at'
>

async function loadStoredList(
  userId: string,
  listId: string,
): Promise<OpenList | null> {
  const header = await loadListHeader(listId)
  if (!header) return null
  const onDashboard = loadDashboardCache(userId)?.find((l) => l.id === listId)
  return {
    ...header,
    is_default: onDashboard?.is_default ?? false,
    archived_at: onDashboard?.archived_at ?? null,
  }
}

export function ListRoute() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { getToken, user } = useAuth()
  const userId = user!.id
  const online = useOnline()
  const [list, setList] = useState<(OpenList & { isAnswered: boolean }) | null>(
    null,
  )
  const [edits, setEdits] = useState(0)
  const isOpen = list !== null && list.id === id
  const isAnswered = isOpen && list.isAnswered
  const [failure, setFailure] = useState<{
    listId: string
    reason: 'not_found' | 'forbidden' | 'offline' | 'unknown'
  } | null>(null)
  const isLost =
    failure?.reason === 'not_found' || failure?.reason === 'forbidden'
  const error =
    failure?.listId === id && (isLost || !isOpen) ? failure?.reason : undefined
  usePageTitle(list?.name ?? undefined)

  const loseList = useCallback(
    (listId: string, reason: 'not_found' | 'forbidden') => {
      void deleteListCopy(listId)
      setFailure({ listId, reason })
    },
    [],
  )

  const applyEdit = (listId: string, patch: Partial<OpenList>) => {
    setList((prev) => (prev?.id === listId ? { ...prev, ...patch } : prev))
    setEdits((n) => n + 1)
  }

  useEffect(() => {
    if (!id || isAnswered) return
    let cancelled = false
    const stored = loadStoredList(userId, id)
    void stored.then((copy) => {
      if (!copy || cancelled) return
      setList((prev) =>
        prev?.id === id ? prev : { ...copy, isAnswered: false },
      )
    })
    getList(getToken, id)
      .then((data) => {
        if (cancelled) return
        setList({ ...(data as ApiList), isAnswered: true })
        setFailure(null)
      })
      .catch(async (err: unknown) => {
        await stored
        if (cancelled) return
        if (err instanceof ApiError && err.status === 404)
          loseList(id, 'not_found')
        else if (err instanceof ApiError && err.status === 403)
          loseList(id, 'forbidden')
        else
          setFailure({
            listId: id,
            reason: isNetworkError(err) ? 'offline' : 'unknown',
          })
      })
    return () => {
      cancelled = true
    }
  }, [id, userId, getToken, loseList, online, isAnswered, edits])

  if (error) {
    return (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100dvh',
          gap: 12,
        }}
      >
        <p style={{ color: 'var(--ink-2)' }}>
          {error === 'not_found'
            ? 'Lista no encontrada.'
            : error === 'forbidden'
              ? 'No tienes acceso a esta lista.'
              : error === 'offline'
                ? 'Sin conexión. Esta lista se abrirá cuando vuelva la señal.'
                : 'Error al cargar la lista.'}
        </p>
        <button
          onClick={() => navigate('/')}
          style={{
            color: 'var(--accent)',
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            fontSize: 'var(--fs-14)',
          }}
        >
          Volver al inicio
        </button>
      </div>
    )
  }

  if (!list) {
    return (
      <div
        role="status"
        aria-label="Cargando"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100dvh',
        }}
      >
        <span
          style={{
            width: 32,
            height: 32,
            borderRadius: '50%',
            border: '3px solid var(--border)',
            borderTopColor: 'var(--accent)',
            animation: 'spin 0.8s linear infinite',
            display: 'block',
          }}
        />
      </div>
    )
  }

  return (
    <ListScreen
      listId={list.id}
      listName={list.name}
      listEmoji={list.emoji}
      listOwnerId={list.owner_id}
      isDefault={list.is_default}
      isArchived={Boolean(list.archived_at)}
      onRename={(name) => applyEdit(list.id, { name })}
      onEmojiChange={(emoji) => applyEdit(list.id, { emoji })}
      onSetDefault={(isDefault) =>
        applyEdit(list.id, { is_default: isDefault })
      }
      onArchived={(wasDefault) => {
        const notice: ArchiveNotice = {
          kind: 'archived',
          listId: list.id,
          wasDefault,
        }
        navigate('/', { replace: true, state: { notice } })
      }}
      onUnarchived={() => applyEdit(list.id, { archived_at: null })}
      onBack={() => navigate(list.archived_at ? '/archived' : '/')}
      onListGone={loseList}
    />
  )
}
