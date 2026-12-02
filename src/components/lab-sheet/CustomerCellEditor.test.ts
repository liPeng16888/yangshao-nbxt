import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import ElementPlus, { ElMessage } from 'element-plus'
import CustomerCellEditor from './CustomerCellEditor.vue'
import { checkBlacklist } from '@/api/blacklist'
import { searchCustomers } from '@/api/customer'
import { searchLabCustomerHistory } from '@/api/labSheet'
import type { Customer, CustomerSuggestions } from '@/types/customer'
import { writeTextToClipboard } from '@/utils/clipboard'

vi.mock('@/api/customer', () => ({
  createCustomer: vi.fn(),
  deleteCustomer: vi.fn(),
  searchCustomers: vi.fn()
}))

vi.mock('@/api/labSheet', () => ({
  searchLabCustomerHistory: vi.fn()
}))

vi.mock('@/api/blacklist', () => ({
  checkBlacklist: vi.fn().mockResolvedValue({ hit: false, records: [] })
}))

vi.mock('@/utils/clipboard', () => ({
  writeTextToClipboard: vi.fn()
}))

const wang: Customer = { id: 'customer-wang', name: '王总', phone: '13000000001' }
const li: Customer = { id: 'customer-li', name: '李总', phone: '13000000002' }
const emptySuggestions = { items: [], hasMore: false }
const optionFor = (customer: Customer) => expect.objectContaining({ customer })

afterEach(() => {
  vi.restoreAllMocks()
  vi.mocked(checkBlacklist).mockReset().mockResolvedValue({ hit: false, records: [] })
  vi.mocked(searchLabCustomerHistory).mockReset().mockResolvedValue(emptySuggestions)
  vi.mocked(searchCustomers).mockReset().mockResolvedValue([])
  vi.mocked(writeTextToClipboard).mockReset()
})

describe('CustomerCellEditor', () => {
  it.each(['payer', 'recipient'] as const)('shows saved customers first, then searches history when typing into %s', async (customerRole) => {
    const history: Customer = { id: '', name: '历史客户 8319' }
    vi.mocked(searchCustomers).mockResolvedValue([wang])
    vi.mocked(searchLabCustomerHistory).mockResolvedValue({ items: [history], hasMore: false })
    const wrapper = mount(CustomerCellEditor, {
      attachTo: document.body,
      props: { customerRole },
      global: { plugins: [ElementPlus] }
    })
    try {
      const input = wrapper.get('input')
      const shown = (selector: string) => Array.from(document.querySelectorAll<HTMLElement>(selector))
        .find((option) => window.getComputedStyle(option.closest('.el-popper')!).display !== 'none')

      await input.trigger('click')
      await vi.waitFor(() => expect(shown('.customer-select-popper .customer-suggestion')?.textContent ?? '').toContain('王总'))
      expect(searchCustomers).toHaveBeenCalledWith('')
      expect(searchLabCustomerHistory).not.toHaveBeenCalled()

      await input.setValue('8319')
      await vi.waitFor(() => expect(shown('.customer-select-popper .customer-history-suggestion')?.textContent ?? '').toContain('历史客户 8319'))
      expect(searchLabCustomerHistory).toHaveBeenCalledWith(customerRole, '8319')

      await input.setValue('')
      await vi.waitFor(() => expect(shown('.customer-select-popper .customer-suggestion')?.textContent ?? '').toContain('王总'))
    } finally {
      wrapper.unmount()
    }
  })

  it.each([
    ['payer', '开封矿业 8319', 'customerText', 'customerIds'],
    ['recipient', '检测群 8319', 'recipientCustomerText', 'recipientCustomerIds']
  ] as const)('selects a matching historical entry for the %s role', async (role, value, textField, idsField) => {
    const history: Customer = { id: '', name: value }
    vi.mocked(searchLabCustomerHistory).mockResolvedValueOnce({ items: [wang, history], hasMore: false })
    const wrapper = mount(CustomerCellEditor, {
      props: { customerRole: role, selectionLimit: role === 'payer' ? 1 : 0 },
      global: { plugins: [ElementPlus] }
    })
    const select = wrapper.getComponent({ name: 'ElSelect' })
    await select.props('remoteMethod')(' 8319 ')
    await flushPromises()

    expect(searchLabCustomerHistory).toHaveBeenCalledWith(role, '8319')
    const options = wrapper.findAllComponents({ name: 'ElOption' })
    expect(options.map((option) => option.props('value'))).toEqual([optionFor(wang), optionFor(history)])
    select.vm.$emit('update:modelValue', [options[1].props('value')])
    expect(wrapper.emitted('update')?.at(-1)?.[0]).toMatchObject({ [textField]: value, [idsField]: [] })
  })

  it('does not display older suggestions after a faster new search', async () => {
    let resolveOld!: (values: CustomerSuggestions) => void
    const recent: Customer = { id: '', name: '新客户 8921' }
    vi.mocked(searchLabCustomerHistory)
      .mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
      .mockResolvedValueOnce({ items: [recent], hasMore: false })
    const wrapper = mount(CustomerCellEditor, { global: { plugins: [ElementPlus] } })
    const remoteMethod = wrapper.getComponent({ name: 'ElSelect' }).props('remoteMethod')
    const oldSearch = remoteMethod('8920')
    await remoteMethod('8921')
    resolveOld({ items: [{ id: '', name: '旧客户 8920' }], hasMore: false })
    await oldSearch
    await flushPromises()

    expect(wrapper.findAllComponents({ name: 'ElOption' }).map((option) => option.props('value')))
      .toEqual([optionFor(recent)])
  })

  it('invalidates in-flight results while the next input is still debouncing and skips short queries', async () => {
    let resolveOld!: (values: CustomerSuggestions) => void
    vi.mocked(searchLabCustomerHistory).mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve }))
    const wrapper = mount(CustomerCellEditor, { global: { plugins: [ElementPlus] } })
    try {
      const select = wrapper.getComponent({ name: 'ElSelect' })
      expect(select.props('debounce')).toBe(300)
      const remoteMethod = select.props('remoteMethod')
      const pending = remoteMethod('8319')
      await wrapper.get('input').setValue('123')
      resolveOld({ items: [wang], hasMore: false })
      await pending
      await remoteMethod('123')
      await flushPromises()
      expect(searchLabCustomerHistory).toHaveBeenCalledTimes(1)
      expect(wrapper.findAllComponents({ name: 'ElOption' }).filter((option) => !option.props('created'))).toHaveLength(0)
    } finally {
      wrapper.unmount()
    }
  })

  it('keeps same-name suggestions distinct and saves the chosen historical phone without a customer ID', async () => {
    const history: Customer = { id: '', name: wang.name, phone: '130 0001 0001' }
    vi.mocked(searchLabCustomerHistory).mockResolvedValueOnce({ items: [wang, history], hasMore: true })
    const wrapper = mount(CustomerCellEditor, { global: { plugins: [ElementPlus] } })
    const select = wrapper.getComponent({ name: 'ElSelect' })
    await select.props('remoteMethod')('王总')
    await flushPromises()
    const options = wrapper.findAllComponents({ name: 'ElOption' })
    expect(options.map((option) => option.props('label'))).toEqual(['王总 · 尾号 00001', '王总 · 尾号 10001'])
    expect(select.vm.$slots.footer?.().some((node: { children?: unknown }) => String(node.children).includes('请输'))).toBe(true)
    select.vm.$emit('update:modelValue', [options[1].props('value')])
    expect(wrapper.emitted('update')?.at(-1)?.[0]).toMatchObject({
      customerText: '王总', customerIds: [], customers: [history]
    })
  })

  it('opens a suggestion on typing and applies it when clicked', async () => {
    vi.mocked(searchLabCustomerHistory).mockResolvedValueOnce({ items: [{ id: '', name: '测试客户 8319' }], hasMore: false })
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

  it.each([
    ['payer', '831', 'customerText'],
    ['recipient', '东', 'recipientCustomerText']
  ] as const)('confirms manually typed %s text before the search runs', async (customerRole, text, field) => {
    const wrapper = mount(CustomerCellEditor, {
      attachTo: document.body,
      props: { customerRole },
      global: { plugins: [ElementPlus] }
    })
    try {
      const input = wrapper.get('input')
      input.element.focus()
      await input.setValue(text)
      await input.trigger('keydown', { key: 'Enter', code: 'Enter', isComposing: true })
      expect(wrapper.emitted('update')).toBeUndefined()
      await input.trigger('keydown', { key: 'Enter', code: 'Enter' })
      expect(wrapper.emitted('update')?.at(-1)?.[0]).toMatchObject({ [field]: text })
      expect(searchLabCustomerHistory).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it('leaves the next field focused when leaving a filled customer field', async () => {
    const nextField = document.createElement('input')
    document.body.append(nextField)
    const wrapper = mount(CustomerCellEditor, {
      attachTo: document.body,
      props: { modelValue: wang.name, selectedCustomers: [wang] },
      global: { plugins: [ElementPlus] }
    })
    try {
      wrapper.get('input').element.focus()
      nextField.focus()
      await flushPromises()
      await new Promise((resolve) => window.setTimeout(resolve, 0))
      expect(document.activeElement).toBe(nextField)
    } finally {
      wrapper.unmount()
      nextField.remove()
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

    vi.mocked(searchLabCustomerHistory).mockResolvedValueOnce({ items: [li], hasMore: false })
    const select = wrapper.findComponent({ name: 'ElSelect' })
    await select.props('remoteMethod')('李总')
    await flushPromises()
    select.vm.$emit('update:modelValue', [wrapper.getComponent({ name: 'ElOption' }).props('value')])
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

    vi.mocked(searchLabCustomerHistory).mockResolvedValueOnce({ items: [li], hasMore: false })
    await select.props('remoteMethod')('李总')
    await flushPromises()
    select.vm.$emit('update:modelValue', [...select.props('modelValue'), wrapper.getComponent({ name: 'ElOption' }).props('value')])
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

    expect(select.props('modelValue')).toEqual([optionFor(wang)])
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

  it('copies only the chosen recipient, including manually entered recipients', async () => {
    vi.mocked(writeTextToClipboard).mockResolvedValue(undefined)
    const wrapper = mount(CustomerCellEditor, {
      attachTo: document.body,
      props: { customerRole: 'recipient', modelValue: '王总、手动收件人', selectedCustomers: [wang] },
      global: { plugins: [ElementPlus] }
    })
    try {
      const copyButton = wrapper.get('[aria-label="选择要复制的客户"]')
      await copyButton.trigger('click')
      expect(writeTextToClipboard).not.toHaveBeenCalled()
      const copyOption = async (text: string) => {
        const item = await vi.waitFor(() => {
          const entry = [...document.querySelectorAll<HTMLElement>('.customer-copy-entry')].find((node) => node.textContent === text)
          expect(entry).toBeDefined()
          return entry!
        })
        item.click()
        await flushPromises()
      }
      await copyOption('王总 13000000001')
      await copyButton.trigger('click')
      await copyOption('手动收件人')
      expect(vi.mocked(writeTextToClipboard).mock.calls).toEqual([['王总 13000000001'], ['手动收件人']])
      expect(wrapper.emitted('update')).toBeUndefined()
    } finally {
      wrapper.unmount()
    }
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
