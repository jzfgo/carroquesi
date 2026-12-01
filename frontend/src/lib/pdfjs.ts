let pdfjs: Promise<typeof import('pdfjs-dist')> | undefined

export function getPdfjs(): Promise<typeof import('pdfjs-dist')> {
  return (pdfjs ??= load().catch((e: unknown) => {
    pdfjs = undefined
    throw e
  }))
}

async function load(): Promise<typeof import('pdfjs-dist')> {
  const [lib, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  lib.GlobalWorkerOptions.workerSrc = worker.default
  return lib
}
