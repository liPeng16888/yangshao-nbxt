import { describe, expect, it, vi } from 'vitest'

import { desktopTargets } from './config'
import { confirmAndOpenExternalLink } from './external-links'

describe('external link confirmation', () => {
  it.each([
    'https://www.kuaidi100.com/chaxun?com=shunfeng&nu=SF1234567890',
    'https://www.kuaidi100.com/',
  ])('opens a fixed express lookup in the system browser directly', async (url) => {
    const confirm = vi.fn()
    const openExternal = vi.fn().mockResolvedValue(undefined)
    await expect(confirmAndOpenExternalLink(url, desktopTargets.internal, confirm, openExternal)).resolves.toBe('opened')
    expect(confirm).not.toHaveBeenCalled()
    expect(openExternal).toHaveBeenCalledWith(url)
  })

  it.each([
    'https://www.kuaidi100.com/chaxun?com=shunfeng&nu=SF1234567890&phone=13100000000',
    'https://www.kuaidi100.com/chaxun?com=shunfeng&nu=SF1234567890#example',
    'https://www.kuaidi100.com.evil.example/chaxun?com=shunfeng&nu=SF1234567890',
  ])('keeps confirmation for links outside the fixed lookup format', async (url) => {
    const confirm = vi.fn().mockResolvedValue(false)
    const openExternal = vi.fn()
    await expect(confirmAndOpenExternalLink(url, desktopTargets.internal, confirm, openExternal)).resolves.toBe('cancelled')
    expect(confirm).toHaveBeenCalledOnce()
    expect(openExternal).not.toHaveBeenCalled()
  })

  it('opens an ordinary HTTPS link in the system browser after confirmation', async () => {
    const confirm = vi.fn().mockResolvedValue(true)
    const openExternal = vi.fn().mockResolvedValue(undefined)

    await expect(
      confirmAndOpenExternalLink(
        'https://www.electronjs.org/docs/latest/',
        desktopTargets.internal,
        confirm,
        openExternal,
      ),
    ).resolves.toBe('opened')
    expect(confirm).toHaveBeenCalledWith('https://www.electronjs.org')
    expect(openExternal).toHaveBeenCalledWith(
      'https://www.electronjs.org/docs/latest/',
    )
  })

  it('does not open an external HTTPS link when confirmation is canceled', async () => {
    const confirm = vi.fn().mockResolvedValue(false)
    const openExternal = vi.fn().mockResolvedValue(undefined)

    await expect(
      confirmAndOpenExternalLink(
        'https://example.com/help',
        desktopTargets.internal,
        confirm,
        openExternal,
      ),
    ).resolves.toBe('cancelled')
    expect(openExternal).not.toHaveBeenCalled()
  })

  it.each([
    'http://example.com',
    'file:///etc/passwd',
    'mailto:user@example.com',
    'https://www.ysjc.art.evil.com/phishing',
    'https://www.ysjc.art@evil.com/phishing',
  ])('blocks unsafe or deceptive external URL %s without prompting', async (url) => {
    const confirm = vi.fn().mockResolvedValue(true)
    const openExternal = vi.fn().mockResolvedValue(undefined)

    await expect(
      confirmAndOpenExternalLink(
        url,
        desktopTargets.internal,
        confirm,
        openExternal,
      ),
    ).resolves.toBe('blocked')
    expect(confirm).not.toHaveBeenCalled()
    expect(openExternal).not.toHaveBeenCalled()
  })
})
