import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ElementPlus, { ElMessage } from 'element-plus'
import CustomerCellEditor from './CustomerCellEditor.vue'
import { searchCustomers } from '@/api/customer'
import { searchLabCustomerHistory } from '@/api/labSheet'
import type { Customer } from '@/types/customer'
import { writeTextToClipboard } from '@/utils/clipboard'

vi.mock('@/api/customer', () => ({
  createCustomer: vi.fn(),
  deleteCustomer: vi.fn(),
  searchCustomers: vi.fn().mockResolvedValue([])
}))

vi.mock('@/api/labSheet', () => ({
  searchLabCustomerHistory: vi.fn().mockResolvedValue([])
}))

vi.mock('@/api/blacklist', () => ({
  checkBlacklist: vi.fn().mockResolvedValue({ hit: false, records: [] })
}))

vi.mock('@/utils/clipboard', () => ({
  writeTextToClipboard: vi.fn()
}))

const wang: Customer = { id: 'customer-wang', name: '王总', phone: '13000000001' }
const li: Customer = { id: 'customer-li', name: '李总', phone: '13000000002' }

afterEach(() => {
  vi.restoreAllMocks()
  vi.mocked(searchCustomers).mockReset().mockResolvedValue([])
  vi.mocked(searchLabCustomerHistory).mockReset().mockResolvedValue([])
  vi.mocked(writeTextToClipboard).mockReset()
})

describe('CustomerCellEditor', () => {
  it.each([
    ['payer', '开封矿业 8319', 'customerText', 'customerIds'],
    ['recipient', '检测群 8319', 'recipientCustomerText', 'recipientCustomerIds']
  ] as const)('selects a matching historical entry for the %s role', async (role, value, textField, idsField) => {
    vi.mocked(searchLabCustomerHistory).mockResolvedValueOnce([value, wang.name])
    vi.mocked(searchCustomers).mockResolvedValueOnce([wang])
    const wrapper = mount(CustomerCellEditor, {
      props: { customerRole: role, selectionLimit: role === 'payer' ? 1 : 0 },
      global: { plugins: [ElementPlus] }
    })
    const select = wrapper.getComponent({ name: 'ElSelect' })
    await select.props('remoteMethod')(' 8319 ')
    await flushPromises()

    expect(searchLabCustomerHistory).toHaveBeenCalledWith(role, '8319')
    const options = wrapper.findAllComponents({ name: 'ElOption' })
    expect(options.map((option) => option.props('value'))).toEqual([wang.name, value])
    select.vm.$emit('update:modelValue', [value])
    expect(wrapper.emitted('update')?.at(-1)?.[0]).toMatchObject({ [textField]: value, [idsField]: [] })
  })

  it('does not display older suggestions after a faster new search', async () => {
    let resolveOld!: (values: string[]) => void
    vi.mocked(searchLabCustomerHistory)
      .mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
      .mockResolvedValueOnce(['新客户 892'])
    const wrapper = mount(CustomerCellEditor, { global: { plugins: [ElementPlus] } })
    const remoteMethod = wrapper.getComponent({ name: 'ElSelect' }).props('remoteMethod')
    const oldSearch = remoteMethod('8')
    await remoteMethod('892')
    resolveOld(['旧客户 8'])
    await oldSearch
    await flushPromises()

    expect(wrapper.findAllComponents({ name: 'ElOption' }).map((option) => option.props('value')))
      .toEqual(['新客户 892'])
  })

  it('opens a suggestion on typing and applies it when clicked', async () => {
    vi.mocked(searchLabCustomerHistory).mockResolvedValueOnce(['测试客户 8319'])
    const wrapper = mount(CustomerCellEditor, {
      attachTo: document.body,
      props: { selectionLimit: 1 },
      global: { plugins: [ElementPlus] }
    })
    try {
      const input = wrapper.get('input')
      await input.trigger('click')
      await input.setValue('8319')
      const option = await vi.waitFor(() => {
        const match = Array.from(document.querySelectorAll<HTMLElement>('.customer-select-popper .customer-history-suggestion'))
          .find((suggestion) => suggestion.textContent?.includes('测试客户 8319'))
        expect(match).toBeDefined()
        return match!
      }, { timeout: 1500 })
      option.click()
      await flushPromises()
      expect(wrapper.emitted('update')?.at(-1)?.[0]).toMatchObject({ customerText: '测试客户 8319', customerIds: [] })
    } finally {
      wrapper.unmount()
    }
  })

  it('emits recipient fields for the data recipient role', async () => {
    const wrapper = mount(CustomerCellEditor, {
      props: {
        customerRole: 'recipient',
        modelValue: '',
        selectedCustomers: [li]
      },
      global: { plugins: [ElementPlus] }
    })

    const select = wrapper.findComponent({ name: 'ElSelect' })
    select.vm.$emit('update:modelValue', ['李总'])
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('update')?.at(-1)).toEqual([{
      recipientCustomerId: 'customer-li',
      recipientCustomerIds: ['customer-li'],
      recipientCustomers: [li],
      recipientCustomerText: '李总'
    }])
    expect(wrapper.emitted('update')?.at(-1)?.[0]).not.toHaveProperty('customerText')
  })

  it('keeps one visible tag and replaces the existing payer in business logic', async () => {
    const wrapper = mount(CustomerCellEditor, {
      props: {
        modelValue: '王总',
        selectedCustomers: [wang, li],
        selectionLimit: 1
      },
      global: { plugins: [ElementPlus] }
    })

    const select = wrapper.findComponent({ name: 'ElSelect' })
    expect(select.props('collapseTags')).toBe(true)
    expect(select.props('maxCollapseTags')).toBe(1)

    select.vm.$emit('update:modelValue', ['王总', '李总'])
    await wrapper.vm.$nextTick()

    expect(wrapper.emitted('update')?.at(-1)).toEqual([{
      customerId: 'customer-li',
      customerIds: ['customer-li'],
      customers: [li],
      customerText: '李总'
    }])
  })

  it('keeps the payer visible on focus so the tag close control remains usable', async () => {
    const wrapper = mount(CustomerCellEditor, {
      props: {
        modelValue: '王总',
        selectedCustomers: [wang],
        selectionLimit: 1
      },
      global: { plugins: [ElementPlus] }
    })

    const select = wrapper.findComponent({ name: 'ElSelect' })
    select.vm.$emit('focus', new FocusEvent('focus'))
    await wrapper.vm.$nextTick()

    expect(select.props('modelValue')).toEqual(['王总'])
    expect(wrapper.emitted('update')).toBeUndefined()
  })

  it('clears the payer when the selected tag close control removes it', async () => {
    const wrapper = mount(CustomerCellEditor, {
      props: {
        modelValue: '王总',
        selectedCustomers: [wang],
        selectionLimit: 1
      },
      global: { plugins: [ElementPlus] }
    })

    const select = wrapper.findComponent({ name: 'ElSelect' })
    select.vm.$emit('update:modelValue', [])
    await wrapper.vm.$nextTick()

    expect(select.props('modelValue')).toEqual([])
    expect(wrapper.emitted('update')?.at(-1)).toEqual([{
      customerId: undefined,
      customerIds: [],
      customers: [],
      customerText: ''
    }])
  })

  it('replaces the previous payer with manual input and emits the payer patch', async () => {
    const wrapper = mount(CustomerCellEditor, {
      props: {
        modelValue: '王总',
        selectedCustomers: [wang],
        selectionLimit: 1
      },
      global: { plugins: [ElementPlus] }
    })

    const select = wrapper.findComponent({ name: 'ElSelect' })
    select.vm.$emit('update:modelValue', ['王总', '手动客户'])
    await wrapper.vm.$nextTick()

    expect(select.props('modelValue')).toEqual(['手动客户'])
    expect(wrapper.emitted('update')?.at(-1)).toEqual([{
      customerId: undefined,
      customerIds: [],
      customers: [],
      customerText: '手动客户'
    }])
  })

  it('uses the role name as the compact placeholder', () => {
    const payer = mount(CustomerCellEditor, {
      props: { customerRole: 'payer' },
      global: { plugins: [ElementPlus] }
    })
    const recipient = mount(CustomerCellEditor, {
      props: { customerRole: 'recipient' },
      global: { plugins: [ElementPlus] }
    })

    expect(payer.findComponent({ name: 'ElSelect' }).props('placeholder')).toBe('付款客户')
    expect(recipient.findComponent({ name: 'ElSelect' }).props('placeholder')).toBe('数据发送')
  })

  it('keeps only add and copy actions beside the customer field', () => {
    const wrapper = mount(CustomerCellEditor, {
      props: {
        modelValue: '王总',
        selectedCustomers: [wang]
      },
      global: { plugins: [ElementPlus] }
    })

    expect(wrapper.find('[aria-label="新增客户"]').exists()).toBe(true)
    expect(wrapper.find('[aria-label="复制客户信息"]').exists()).toBe(true)
    expect(wrapper.find('[aria-label="删除已选客户"]').exists()).toBe(false)
    expect(wrapper.findAll('.customer-actions .el-button')).toHaveLength(2)
  })

  it('prevents a second pending copy and shows one success toast', async () => {
    let resolveCopy!: () => void
    vi.mocked(writeTextToClipboard).mockReturnValueOnce(new Promise<void>((resolve) => { resolveCopy = resolve }))
    const success = vi.spyOn(ElMessage, 'success').mockReturnValue({ close: vi.fn() } as never)
    const wrapper = mount(CustomerCellEditor, {
      props: { modelValue: '王总', selectedCustomers: [wang] },
      global: { plugins: [ElementPlus] }
    })
    const copyButton = wrapper.get('[aria-label="复制客户信息"]')

    await copyButton.trigger('click')
    await copyButton.trigger('click')

    expect(writeTextToClipboard).toHaveBeenCalledTimes(1)
    expect(copyButton.attributes('disabled')).toBeDefined()

    resolveCopy()
    await flushPromises()
    expect(success).toHaveBeenCalledTimes(1)
  })

  it('shows one error toast when copying customer information fails', async () => {
    vi.mocked(writeTextToClipboard).mockRejectedValueOnce(new Error('复制失败'))
    const error = vi.spyOn(ElMessage, 'error').mockReturnValue({ close: vi.fn() } as never)
    const wrapper = mount(CustomerCellEditor, {
      props: { modelValue: '王总', selectedCustomers: [wang] },
      global: { plugins: [ElementPlus] }
    })

    await wrapper.get('[aria-label="复制客户信息"]').trigger('click')
    await flushPromises()

    expect(error).toHaveBeenCalledTimes(1)
  })

  it('shows the customer role inside an empty field before it is focused', async () => {
    const wrapper = mount(CustomerCellEditor, {
      props: { customerRole: 'payer' },
      global: { plugins: [ElementPlus] }
    })

    expect(wrapper.find('.customer-empty-label').text()).toBe('付款客户')

    const select = wrapper.findComponent({ name: 'ElSelect' })
    select.vm.$emit('focus', new FocusEvent('focus'))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.customer-empty-label').exists()).toBe(false)

    select.vm.$emit('blur', new FocusEvent('blur'))
    await wrapper.vm.$nextTick()
    expect(wrapper.find('.customer-empty-label').text()).toBe('付款客户')
  })
})
