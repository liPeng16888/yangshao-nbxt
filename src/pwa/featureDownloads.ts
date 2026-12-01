export function isVersionedAssetPath(path: unknown): path is string {
  return typeof path === 'string' && /^\/assets\/[^/?#]+-[\w-]{8}\.(js|css|png|svg|ico|woff2)$/.test(path)
}

export function startFeatureDownloads(listPath: string) {
  const work = new AbortController()
  let timer: number | undefined

  function schedule() {
    timer = window.setTimeout(() => void downloadAll(), 2000)
  }

  async function downloadAll() {
    try {
      const assets: unknown = await fetchAsset(listPath, work.signal, (response) => response.json())
      if (!Array.isArray(assets)) return

      for (const asset of new Set(assets.filter(isVersionedAssetPath))) {
        if (work.signal.aborted) break
        await fetchAsset(asset, work.signal, (response) => response.arrayBuffer()).catch(() => undefined)
      }
    } catch {
      // The background download may be interrupted. Normal route loading remains available.
    }
  }

  if (document.readyState === 'complete') schedule()
  else window.addEventListener('load', schedule, { once: true })

  return () => {
    window.removeEventListener('load', schedule)
    window.clearTimeout(timer)
    work.abort()
  }
}

async function fetchAsset<T>(path: string, stop: AbortSignal, read: (response: Response) => Promise<T>) {
  const request = new AbortController()
  const abort = () => request.abort()
  stop.addEventListener('abort', abort, { once: true })
  const deadline = window.setTimeout(abort, 30_000)

  try {
    const response = await fetch(path, { priority: 'low', signal: request.signal })
    if (response.ok) return await read(response)
  } finally {
    window.clearTimeout(deadline)
    stop.removeEventListener('abort', abort)
  }
}
