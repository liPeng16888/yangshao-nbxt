import { flushPromises, mount } from '@vue/test-utils'
import ElementPlus, { ElSelect } from 'element-plus'
import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCustomerSampleStats } from '@/api/financeBills'
import { emptyCustomerSampleStats } from '@/utils/financeBills'
import FinanceCustomerSampleStatsPage from './FinanceCustomerSampleStatsPage.vue'

const layout = vi.hoisted(() => ({ mobile: false }))
vi.mock('@/composables/useMobileLayout', () => ({ useMobileLayout: () => ({ isMobileLayout: ref(layout.mobile) }) }))
vi.mock('@/api/financeBills', () => ({ getCustomerSampleStats: vi.fn() }))

const alpha = emptyCustomerSampleStats('甲客户')
alpha.total = 3
alpha.counts.已结款 = 2
alpha.counts.预存款 = 1
alpha.samples = [
  { id: 'a2', date: '2026-11-29', sequence: '002', elements: '铁、硅', amount: 45.5, status: '预存款' },
  { id: 'a1', date: '2026-11-28', sequence: '001', elements: '', amount: null, status: '已结款' }
]
const beta = emptyCustomerSampleStats('乙客户')
beta.total = 2
beta.counts.未结款 = 1
beta.counts.未选择 = 1

beforeEach(() => {
  layout.mobile = false
  vi.mocked(getCustomerSampleStats).mockReset().mockResolvedValue({
    customerOptions: ['甲客户', '乙客户', '零样品客户'],
    rows: [alpha, beta]
  })
})

describe('FinanceCustomerSampleStatsPage', () => {
  it('filters one or more payers and updates all status totals', async () => {
    const wrapper = mount(FinanceCustomerSampleStatsPage, { global: { plugins: [ElementPlus] } })
    await flushPromises()
    expect(wrapper.findAll('.stats-summary dd').map((item) => item.text())).toEqual(['5', '2', '1', '0', '1', '1'])

    const select = wrapper.getComponent(ElSelect)
    select.vm.$emit('update:modelValue', ['甲客户', '零样品客户'])
    await flushPromises()
    expect(wrapper.findAll('.stats-customer-name').map((name) => name.text())).toEqual(['甲客户', '零样品客户'])
    expect(wrapper.findAll('.stats-summary dd').map((item) => item.text())).toEqual(['3', '2', '0', '0', '1', '0'])
    expect(wrapper.findAll('tbody tr')[1].get('td').text()).toBe('0')
    wrapper.unmount()
  })

  it.each([false, true])('starts collapsed and reveals only the chosen customer by date (mobile=%s)', async (mobile) => {
    layout.mobile = mobile
    const wrapper = mount(FinanceCustomerSampleStatsPage, { global: { plugins: [ElementPlus] } })
    await flushPromises()
    const [first, second] = wrapper.findAll('.stats-details-toggle')
    expect(first.attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('.sample-details').exists()).toBe(false)
    await first.trigger('click')
    expect(second.attributes('aria-expanded')).toBe('false')
    const detail = wrapper.get('.sample-details')
    expect(detail.findAll('.sample-date').map((date) => date.text())).toEqual(['2026-11-29', '2026-11-28'])
    expect(detail.text()).toContain('002铁、硅¥45.50预存款')
    expect(detail.text()).toContain('001未填写未填写已结款')
    await first.trigger('click')
    expect(wrapper.find('.sample-details').exists()).toBe(false)
    wrapper.unmount()
  })

  it('queries the chosen date range and shows customer counts as cards on mobile', async () => {
    layout.mobile = true
    const wrapper = mount(FinanceCustomerSampleStatsPage, { global: { plugins: [ElementPlus] } })
    await flushPromises()
    const dates = wrapper.findAll('input[type="date"]')
    await dates[0].setValue('2026-11-08')
    await dates[1].setValue('2026-11-20')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(getCustomerSampleStats).toHaveBeenLastCalledWith('2026-11-08', '2026-11-20', expect.any(AbortSignal))
    expect(wrapper.text()).toContain('2026-11-08 至 2026-11-20')
    expect(wrapper.find('.stats-table').exists()).toBe(false)
    expect(wrapper.findAll('.stats-customer-card')).toHaveLength(2)
    expect(wrapper.get('.stats-customer-card').text()).toContain('3 个样品')
    wrapper.unmount()
  })
})
