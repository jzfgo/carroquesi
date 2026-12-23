import { getCategories } from './api'
import {
  categoryName,
  loadCategories,
  matchesCategory,
  sortCategories,
} from './categories'

vi.mock('./api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./api')>()),
  getCategories: vi.fn(),
}))

const getToken = () => Promise.resolve('t')

describe('matchesCategory', () => {
  test('matches a word by its start, without accents or case', () => {
    expect(matchesCategory('Cápsulas de café', 'CAF')).toBe(true)
    expect(matchesCategory('Cafés molidos', 'cafe')).toBe(true)
  })

  test('does not match inside a word', () => {
    expect(matchesCategory('Descafeinados', 'caf')).toBe(false)
  })

  test('every typed word must start some word of the name', () => {
    expect(matchesCategory('Cafés molidos', 'mol caf')).toBe(true)
    expect(matchesCategory('Cafés molidos', 'caf sol')).toBe(false)
  })

  test('splits the name on punctuation', () => {
    expect(matchesCategory('Té (infusiones)', 'inf')).toBe(true)
  })

  test('an empty query matches everything', () => {
    expect(matchesCategory('Aguas', '  ')).toBe(true)
  })
})

test('sortCategories orders by the Spanish name', () => {
  const sorted = sortCategories([
    { id: 'b', name: 'Ñoquis' },
    { id: 'c', name: 'Zumos' },
    { id: 'a', name: 'Ácidos' },
    { id: 'd', name: 'Nata' },
  ])
  expect(sorted.map((c) => c.name)).toEqual([
    'Ácidos',
    'Nata',
    'Ñoquis',
    'Zumos',
  ])
})

test('loadCategories fetches once and names the ids it knows', async () => {
  vi.mocked(getCategories).mockResolvedValue([
    { id: 'en:waters', name: 'Aguas' },
    { id: 'en:milks', name: 'Leches' },
  ])

  const first = await loadCategories(getToken)
  await loadCategories(getToken)

  expect(getCategories).toHaveBeenCalledTimes(1)
  expect(first.map((c) => c.id)).toEqual(['en:waters', 'en:milks'])
  expect(categoryName('en:milks')).toBe('Leches')
  expect(categoryName('en:none')).toBeNull()
})
