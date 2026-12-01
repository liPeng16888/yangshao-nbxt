import { afterEach, describe, expect, it, vi } from 'vitest'
import { startFeatureDownloads } from './featureDownloads'

const list = '/assets/feature-assets-897b607c161d.json'

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('background feature downloads', () => {
  it('waits for the window to load and downloads only versioned static files in order', async () => {
    vi.useFakeTimers()
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading')
    const report = '/assets/ReportPage-aB1cD2eF.js'
    const express = '/assets/ExpressSamplesPage-bC1dE2fG.css'
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => [report, '/api/private', report, express] })
      .mockRejectedValueOnce(new Error('temporary download failure'))
      .mockResolvedValueOnce({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })
    vi.stubGlobal('fetch', fetch)

    const cancel = startFeatureDownloads(list)
    await vi.advanceTimersByTimeAsync(5000)
    expect(fetch).not.toHaveBeenCalled()

    window.dispatchEvent(new Event('load'))
    expect(fetch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(5000)

    expect(fetch.mock.calls.map(([path]) => path)).toEqual([list, report, express])
    expect(fetch).toHaveBeenLastCalledWith(express, expect.objectContaining({ priority: 'low' }))
    cancel()
  })

  it('aborts a current download and skips remaining files when leaving the workspace', async () => {
    vi.useFakeTimers()
    vi.spyOn(document, 'readyState', 'get').mockReturnValue('complete')
    const fetch = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ['/assets/a-12345678.js', '/assets/b-12345678.js'] })
      .mockImplementationOnce((_path, { signal }: RequestInit) => new Promise((_, reject) => {
        signal!.addEventListener('abort', () => reject(signal!.reason), { once: true })
      }))
    vi.stubGlobal('fetch', fetch)

    const cancel = startFeatureDownloads(list)
    await vi.advanceTimersByTimeAsync(5000)
    const signal = fetch.mock.calls[1][1].signal as AbortSignal
    cancel()
    await vi.advanceTimersByTimeAsync(5000)

    expect(signal.aborted).toBe(true)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
