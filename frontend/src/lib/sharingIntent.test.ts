import { afterEach, expect, test } from 'vitest'
import { hasSharingIntent, markSharingIntent } from './sharingIntent'

afterEach(() => localStorage.clear())

test('sharing one list shows intent on that list only', () => {
  markSharingIntent('a')

  expect(hasSharingIntent('a')).toBe(true)
  expect(hasSharingIntent('b')).toBe(false)
})
