import { expect, it } from 'vitest'
import { ApiError } from './api'
import { hasApiDetail } from './apiDetail'

const body = JSON.stringify({ detail: 'scan_already_linked' })

it.each([
  ['the status and the detail match', new ApiError(409, body), true],
  ['the status differs', new ApiError(502, body), false],
  ['the detail differs', new ApiError(409, '{"detail":"other"}'), false],
  ['the body is not JSON', new ApiError(409, 'Bad Gateway'), false],
  [
    'it is not an API error',
    Object.assign(new Error(body), { status: 409 }),
    false,
  ],
])('when %s', (_, err, expected) => {
  expect(hasApiDetail(err, 409, 'scan_already_linked')).toBe(expected)
})
