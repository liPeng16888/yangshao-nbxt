import { flushPromises, mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import type { AutomationDraft } from '../../../shared/ai/automation-types'
import AiAutomationsPage from './AiAutomationsPage.vue'

const { request, confirm } = vi.hoisted(() => ({ request: vi.fn(), confirm: vi.fn() }))
vi.mock('../../../shared/ai/client', () => ({ aiClient: () => request }))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }))
vi.mock('../api', () => ({ currentAdminUser: () => null, useAdminMocks: false }))
vi.mock('element-plus', () => ({ ElMessageBox: { confirm }, ElMessage: { error: vi.fn(), warning: vi.fn(), success: vi.fn() } }))

const base = '/admin/ai/automations'
function draft(id: string, presentation: 'table' | 'list'): AutomationDraft {
  return {
    id, status: 'PENDING', expiresAt: '2026-12-01T00:00:00Z',
    definition: {
      name: '检测日报', kind: 'report', ownerIds: ['lab'], modelId: 'model', period: 'yesterday', overdueDays: 30,
      schedule: { type: 'daily', time: '09:00' }, destinationIds: ['self'], sendWhen: 'always', instructions: '', steps: []
    },
    accounts: { lab: '化验室' }, destinations: [{ id: 'self', name: '本人私聊' }],
    requirements: [], nextRuns: [], timezone: 'Asia/Shanghai', warnings: [],
    calculationRules: [{ title: '总体汇总', lines: ['平均单价使用已填金额样品计算'] }],
    feishuPreview: {
      title: '检测日报', period: '统计期间示意', sections: [{ title: '检测明细', blocks: ['样品数：8'] }]
    },
    preview: {
      title: '检测日报', period: '统计期间示意', computedAt: '', hasData: true, notes: ['此处使用示例数据展示已选排版。'],
      sections: [{ title: '检测明细', columns: ['样品数'], rows: [[8]], presentation }]
    }
  }
}

it('revises the rendered draft by conversation and asks for a second confirmation before enabling it', async () => {
  const first = draft('first', 'table')
  const latest = draft('latest', 'list')
  request.mockImplementation(async (path, options) => {
    if (path === base + '/capabilities') return {
      accounts: [{ id: 'lab', username: '化验室', account: '123' }],
      models: [{ id: 'model', name: '测试模型', tools: true }], destinations: latest.destinations
    }
    if (path === base) return { items: [] }
    if (path === '/ai/chat') return {
      conversationId: 'conversation', answer: '请核对排版',
      automationDrafts: [options.body.conversationId ? latest : first]
    }
    if (path === base + '/drafts/latest/preview') return {
      ...latest.preview, notes: [], computedAt: '2026-11-29T02:00:00Z',
      sections: [{ ...latest.preview!.sections[0], rows: [[17]] }],
      feishuPreview: { ...latest.feishuPreview, period: '2026-11-28', sourceAccounts: ['化验室'],
        sections: [{ title: '检测明细', blocks: ['样品数：17'] }] }
    }
    if (path === base + '/drafts/latest/confirm') return { id: 'task' }
    throw new Error(`Unexpected call to ${path}`)
  })
  const wrapper = mount(AiAutomationsPage, { global: {
    directives: { loading: () => {} },
    stubs: {
      ElDrawer: { props: ['modelValue'], template: '<div v-if="modelValue"><slot /></div>' },
      ElDialog: true, ElTabs: { template: '<div><slot /></div>' }, ElTabPane: { template: '<div><slot /></div>' },
      ElEmpty: true, ElAlert: true, ElTable: true, ElTableColumn: true, ElSwitch: true, ElCheckboxGroup: true, ElPagination: true, ElForm: { template: '<div><slot /></div>' }, ElFormItem: { template: '<div><slot /></div>' },
      ElSelect: true, ElOption: true, ElTag: { template: '<span><slot /></span>' },
      ElButton: { template: '<button><slot /></button>' },
      ElInput: { props: ['modelValue'], template: '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />' },
      ElCheckbox: { props: ['modelValue'], template: '<label><input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" /><slot /></label>' }
    }
  } })
  const button = (label: string) => wrapper.findAll('button').find(item => item.text() === label)!
  const confirmationCalls = () => request.mock.calls.filter(([path]) => path.endsWith('/confirm'))

  await flushPromises()
  await button('新建任务').trigger('click')
  expect(wrapper.text()).not.toContain('也可以从模板填写')
  await button('选择当前全部账号').trigger('click')
  await wrapper.get('textarea').setValue('每天 9 点汇总昨天检测样品，发给我')
  await button('生成排版草稿').trigger('click')
  await flushPromises()
  expect(wrapper.get('.layout-preview table').text()).toContain('样品数')
  expect(wrapper.get('.mobile-preview').text()).toContain('查看飞书手机版预览')
  expect(wrapper.get('.mobile-preview article').text()).toContain('样品数：8')
  expect(wrapper.get('.calculation-rules').text()).toContain('平均单价使用已填金额样品计算')
  expect(confirmationCalls()).toHaveLength(0)

  await wrapper.get('textarea').setValue('把明细改成列表')
  expect(button('确认启用定时任务').attributes()).toHaveProperty('disabled')
  await button('发送修改或补充').trigger('click')
  await flushPromises()
  expect(wrapper.get('.layout-preview ul').text()).toContain('样品数')
  expect(wrapper.find('.layout-preview table').exists()).toBe(false)
  expect(request).toHaveBeenCalledWith('/ai/chat', {
    method: 'POST',
    body: { text: '把明细改成列表', conversationId: 'conversation', modelId: 'model', ownerIds: ['lab'], automationComposer: {} }
  })

  await button('用实际数据试算').trigger('click')
  await flushPromises()
  expect(wrapper.get('.layout-preview ul').text()).toContain('17')
  expect(wrapper.get('.mobile-preview').text()).toContain('此处显示本次试算的实际统计结果')
  expect(wrapper.get('.mobile-preview').text()).toContain('数据来源账号：化验室')
  expect(wrapper.get('.mobile-preview').text()).toContain('样品数：17')
  expect(confirmationCalls()).toHaveLength(0)
  confirm.mockRejectedValueOnce('cancel').mockResolvedValueOnce(undefined)
  await wrapper.get('input[type=checkbox]').setValue(true)
  await button('确认启用定时任务').trigger('click')
  await flushPromises()
  expect(confirmationCalls()).toHaveLength(0)
  await button('确认启用定时任务').trigger('click')
  await flushPromises()
  expect(confirmationCalls()).toEqual([[base + '/drafts/latest/confirm', { method: 'POST' }]])
  wrapper.unmount()
})
