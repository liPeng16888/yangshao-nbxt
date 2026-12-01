import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElMessageBox } from 'element-plus'
import { ref } from 'vue'
import { expect, it, vi } from 'vitest'
import { listExpressSamples, receiveExpressSample, type ExpressSample } from '@/api/expressSamples'
import ExpressSamplesPage from './ExpressSamplesPage.vue'

vi.mock('@/api/expressSamples', async (original) => ({
  ...await original<typeof import('@/api/expressSamples')>(),
  listExpressSamples: vi.fn(),
  receiveExpressSample: vi.fn()
}))

const view = vi.hoisted(() => ({ mobile: false }))
vi.mock('@/composables/useMobileLayout', () => ({ useMobileLayout: () => ({ isMobileLayout: ref(view.mobile) }) }))

it.each([false, true])('opens a separate logistics page and requires an explicit receipt (mobile=%s)', async (mobile) => {
  view.mobile = mobile
  const row: ExpressSample = {
    id: 'fixture', carrier: 'yunda', trackingNumber: '12345678', senderName: '测试寄件人',
    senderPhone: '12340000', samples: ['样品甲', '样品乙'], note: '',
    updatedAt: '2026-12-01T04:00:00Z', createdAt: '2026-12-01T04:00:00Z', receivedAt: null, receivedByName: null
  }
  const received = { ...row, receivedAt: '2026-12-01T04:10:00Z', receivedByName: '测试收样员' }
  vi.mocked(listExpressSamples).mockReset()
    .mockResolvedValueOnce({ rows: [row], total: 1 })
    .mockResolvedValueOnce({ rows: [received], total: 1 })
  vi.mocked(receiveExpressSample).mockReset().mockResolvedValue(received)
  const confirm = vi.spyOn(ElMessageBox, 'confirm').mockRejectedValueOnce('cancel')
    .mockResolvedValueOnce('confirm' as Awaited<ReturnType<typeof ElMessageBox.confirm>>)
  const wrapper = mount(ExpressSamplesPage, { global: { plugins: [ElementPlus] } })
  try {
    await flushPromises()
    expect(wrapper.classes()).toContain(mobile ? 'express-mobile' : 'express-desktop')
    const link = wrapper.get('a.express-track')
    expect(link.attributes('href')).toBe('https://www.kuaidi100.com/chaxun?com=yunda&nu=12345678')
    expect(link.attributes('target')).toBe('_blank')
    expect(wrapper.text()).toContain('样品甲、样品乙')
    const receiptButton = wrapper.findAll('button').find((button) => button.text() === '确认已收样')!
    await receiptButton.trigger('click')
    await flushPromises()
    expect(receiveExpressSample).not.toHaveBeenCalled()
    await receiptButton.trigger('click')
    await flushPromises()
    expect(receiveExpressSample).toHaveBeenCalledWith(row)
    expect(wrapper.text()).toContain('测试收样员')
    expect(wrapper.text()).not.toContain('确认已收样')
  } finally {
    confirm.mockRestore()
    wrapper.unmount()
  }
})
