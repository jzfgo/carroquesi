import type { ApiList } from '../types'
import { archiveList, unarchiveList } from './api'
import { patchDashboardCache } from './dashboardCache'
import { compareServerInstants } from './serverInstant'

export interface ArchiveNotice {
  kind: 'archived' | 'unarchived'
  listId: string
  wasDefault?: boolean
}

export const ARCHIVE_COPY = {
  archived: 'Lista archivada',
  unarchived: 'Lista desarchivada',
  archiveFailed: 'No se pudo archivar la lista',
  unarchiveFailed: 'No se pudo desarchivar la lista',
}

export function archivedLists(lists: ApiList[]): ApiList[] {
  return lists
    .filter((list) => list.archived_at)
    .sort((a, b) => compareServerInstants(b.archived_at!, a.archived_at!))
}

export async function archive(
  getToken: () => Promise<string>,
  userId: string,
  listId: string,
) {
  await archiveList(getToken, listId)
  patchDashboardCache(userId, listId, {
    archived_at: new Date().toISOString(),
    is_default: false,
  })
}

export async function unarchive(
  getToken: () => Promise<string>,
  userId: string,
  listId: string,
) {
  await unarchiveList(getToken, listId)
  patchDashboardCache(userId, listId, { archived_at: null })
}
