import { beforeEach, expect, it, vi } from 'vitest'
import type { ApiList } from '../types'
import * as api from './api'
import { loadDashboardCache, saveDashboardCache } from './dashboardCache'
import { archive, unarchive } from './listArchive'

vi.mock('./api')

const getToken = async () => 'token'
const casa = { id: 'casa', name: 'Casa', is_default: true, archived_at: null }
const sierra = {
  id: 'sierra',
  name: 'Sierra',
  is_default: false,
  archived_at: '2026-09-01T10:00:00Z',
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  saveDashboardCache('u1', [casa, sierra] as ApiList[])
})

it('archiving marks only that cached list and clears its default', async () => {
  await archive(getToken, 'u1', 'casa')
  expect(loadDashboardCache('u1')).toEqual([
    { ...casa, is_default: false, archived_at: expect.any(String) },
    sierra,
  ])
})

it('unarchiving clears the date of only that cached list', async () => {
  await unarchive(getToken, 'u1', 'sierra')
  expect(loadDashboardCache('u1')).toEqual([
    casa,
    { ...sierra, archived_at: null },
  ])
})

it('a failed request leaves the cache as it was', async () => {
  vi.mocked(api.archiveList).mockRejectedValue(new Error('boom'))
  await expect(archive(getToken, 'u1', 'casa')).rejects.toThrow('boom')
  expect(loadDashboardCache('u1')).toEqual([casa, sierra])
})

it('a broken cache reads as none', () => {
  localStorage.setItem('cqs_dashboard_cache_u1', '{')
  expect(loadDashboardCache('u1')).toBeNull()
})
