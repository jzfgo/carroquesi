import { describe, expect, it } from 'vitest'
import { containerSuggestions, recentContainers } from './containers'

describe('containerSuggestions', () => {
  it('matches the start of the word, ignoring accents and case', () => {
    expect(containerSuggestions('BOTELLI', [])).toEqual(['botellín'])
  })

  it('puts the containers already used first, then the fixed list', () => {
    expect(containerSuggestions('b', ['bolsa', 'botella'])).toEqual([
      'bolsa',
      'botella',
      'bandeja',
      'bote',
      'botellín',
    ])
  })

  it('shows a word in both groups once, in the first', () => {
    expect(containerSuggestions('lat', ['lata'])).toEqual(['lata'])
  })

  it('ignores the spaces around what was typed', () => {
    expect(containerSuggestions('  gar ', [])).toEqual(['garrafa'])
  })

  it('answers nothing when nothing matches', () => {
    expect(containerSuggestions('xyz', [])).toEqual([])
  })
})

describe('recentContainers', () => {
  it('lists the containers of the lines, most recent first', () => {
    expect(
      recentContainers([
        { updated_at: '2026-12-01T10:00:00Z', pack: { container: 'lata' } },
        { updated_at: '2026-12-10T10:00:00Z', pack: { container: 'bolsa' } },
        { updated_at: '2026-12-11T10:00:00Z', pack: null },
      ]),
    ).toEqual(['bolsa', 'lata'])
  })

  it('puts a line with no date after the dated ones', () => {
    expect(
      recentContainers([
        { pack: { container: 'tarro' } },
        { updated_at: '2026-12-01T10:00:00Z', pack: { container: 'lata' } },
      ]),
    ).toEqual(['lata', 'tarro'])
  })
})
