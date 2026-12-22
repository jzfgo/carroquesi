import playwrightConfig from '../../playwright.config.ts?raw'
import environment from './environment.ts?raw'

const viteKeys = (source: string) =>
  new Set(source.match(/\bVITE_[A-Z_]+\b/g) ?? [])

describe('environment', () => {
  it('has every key it reads pinned for the e2e build, so no .env file leaks in', () => {
    const webServer = playwrightConfig.slice(
      playwrightConfig.indexOf('webServer:'),
    )

    const read = viteKeys(environment)
    const pinned = viteKeys(webServer)

    expect(read.size).toBeGreaterThan(0)
    expect([...read].filter((key) => !pinned.has(key))).toEqual([])
  })
})
