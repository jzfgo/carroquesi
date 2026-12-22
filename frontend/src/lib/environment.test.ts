import playwrightConfig from '../../playwright.config.ts?raw'

const sources = import.meta.glob<string>('../**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
})

const viteKeys = (source: string) =>
  new Set(source.match(/\bVITE_[A-Z_]+\b/g) ?? [])

describe('environment', () => {
  it('has every key the app reads pinned for the e2e build, so no .env file leaks in', () => {
    const webServerEnv = playwrightConfig.slice(
      playwrightConfig.indexOf('env: {'),
    )

    const read = viteKeys(Object.values(sources).join('\n'))
    const pinned = viteKeys(webServerEnv)

    expect(read).toContain('VITE_BACKEND_URL')
    expect([...read].filter((key) => !pinned.has(key))).toEqual([])
  })
})
