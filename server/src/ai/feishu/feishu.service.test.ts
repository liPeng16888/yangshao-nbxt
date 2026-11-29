import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FeishuService } from './feishu.service'
import type { CurrentUser } from '../../auth/current-user'
import { encryptAiKey } from '../ai.security'

const root = { id: 'root', role: 'ROOT_ADMIN' } as CurrentUser
function fixture() {
  const rows = new Map([
    ['frontend', { id: 'frontend', appId: 'front-app', publicSiteUrl: 'https://front.example.com', appSecretCipher: encryptAiKey('front-secret'), enabled: true, revision: 3 }],
    ['admin', { id: 'admin', appId: 'admin-app', publicSiteUrl: 'https://admin.example.com', appSecretCipher: encryptAiKey('admin-secret'), enabled: true, revision: 5 }]
  ])
  const many = () => ({ updateMany: vi.fn().mockResolvedValue({ count: 1 }) })
  const prisma = {
    $queryRaw: vi.fn().mockResolvedValue([]), $transaction: vi.fn(),
    aiFeishuConfig: {
      findUnique: vi.fn(({ where }) => Promise.resolve(rows.get(where.id) || null)),
      upsert: vi.fn(({ where, update }) => { const old = rows.get(where.id)!; rows.set(where.id, { ...old, ...update, revision: old.revision + 1 }); return Promise.resolve(rows.get(where.id)) })
    },
    aiFeishuSession: many(), aiFeishuInvitation: many(),
    aiFeishuBinding: { ...many(), findMany: vi.fn().mockResolvedValue([]), findUnique: vi.fn().mockResolvedValue({ id: 'admin-binding', configId: 'admin' }), update: vi.fn() },
    aiAuditLog: { create: vi.fn().mockResolvedValue({}) }, user: { findMany: vi.fn().mockResolvedValue([]) }
  }
  prisma.$transaction.mockImplementation(fn => fn(prisma))
  const config = { assertRoot: vi.fn((user: CurrentUser) => { if (user.role !== 'ROOT_ADMIN') throw Error('root only') }) }
  const access = { isAdmin: (u: CurrentUser) => u.role.includes('ADMIN') }
  return { rows, prisma, service: new FeishuService(prisma as never, config as never, access as never, {} as never, {} as never) }
}
beforeEach(() => vi.stubEnv('AI_API_KEY_SECRET', 'isolated-feishu-unit-secret-at-least-32-bytes'))
afterEach(() => vi.unstubAllEnvs())
describe('Independent robot configuration boundaries', () => {
  it('backend private chat renders an automation review card without enabling it',async()=>{
    const f=fixture(),user={...root,username:'测试管理员',account:'test'},s={id:'s',configId:'admin',revision:2,bindingId:'b',ownerId:'a',ownerIds:['a','b'],conversationId:'conversation'},ctx={s,user,ownerIds:['a','b'],grants:{},channel:{audit:{}},scope:{}}
    const automations={confirm:vi.fn()},ai={chat:vi.fn().mockResolvedValue({conversationId:'conversation',answer:'请核对后启用',proposals:[],automationDrafts:[{id:'draft',definition:{name:'日报'},reviewText:'账号：甲、乙\n运行时间：每天 09:00\n接收位置：本人私聊'}]})}
    const service=new FeishuService(f.prisma as never,{} as never,{isAdmin:()=>true} as never,ai as never,{} as never,automations as never),internal=service as any
    internal.session=vi.fn().mockResolvedValue(s);internal.binding=vi.fn().mockResolvedValue({user,b:{defaultModelId:'m'}});internal.context=vi.fn().mockResolvedValue(ctx);internal.title=vi.fn().mockResolvedValue('测试后台身份');internal.assertScope=vi.fn();internal.action=vi.fn().mockResolvedValue('action-token')
    const output=await service.handle({configId:'admin',appId:'admin-app',tenantKey:'t',openId:'o',chatId:'chat'} as never,{kind:'message',text:'每天9点发日报'} as never)
    expect(output.some(o=>o.type==='card')).toBe(true);expect(JSON.stringify(output)).toContain('确认启用定时任务');expect(automations.confirm).not.toHaveBeenCalled();expect(ai.chat).toHaveBeenCalledWith(user,expect.objectContaining({ownerIds:['a','b']}),ctx.channel)
  })
  it('automation card confirmation is bound to current identity and private conversation',async()=>{
    const f=fixture(),s={id:'s',configId:'admin',revision:2,conversationId:'c'},automations={confirm:vi.fn().mockResolvedValue({name:'日报'})}
    const prisma={...f.prisma,aiFeishuAction:{findUnique:vi.fn().mockResolvedValue({kind:'automation-confirm',sessionId:'s',sessionRevision:2,configRevision:5,expiresAt:new Date(Date.now()+60000),targetId:'draft'})},aiAutomationDraft:{findFirst:vi.fn().mockResolvedValue({id:'draft'})}}
    const service=new FeishuService(prisma as never,{} as never,{} as never,{} as never,{} as never,automations as never),internal=service as any
    internal.context=vi.fn().mockResolvedValue({s,user:root,scope:{}});internal.assertScope=vi.fn()
    await internal.click(s,'token');expect(automations.confirm).toHaveBeenCalledWith(root,'draft');expect(prisma.aiAutomationDraft.findFirst).toHaveBeenCalledWith({where:{id:'draft',actorId:'root',conversationId:'c'}})
    automations.confirm.mockClear();prisma.aiAutomationDraft.findFirst.mockResolvedValue(null as never);await expect(internal.click(s,'token')).rejects.toThrow(/当前身份或会话/);expect(automations.confirm).not.toHaveBeenCalled()
  })
  it('requires explicit, valid audience and masks each secret', async () => {
    const f = fixture()
    await expect(f.service.getConfig(root, 'forged' as never)).rejects.toThrow(/前端机器人/)
    await expect(f.service.getConfig({ role: 'FRONTEND_USER' } as never, 'admin')).rejects.toThrow('root only')
    expect(await f.service.getConfig(root, 'admin')).toMatchObject({ bot: 'admin', appId: 'admin-app', hasSecret: true })
    expect(JSON.stringify(await f.service.getConfig(root, 'admin'))).not.toMatch(/admin-secret|Cipher/)
  })
  it('changing the front App ID revokes only front bindings and sessions', async () => {
    const f = fixture(), admin = { ...f.rows.get('admin')! }
    await f.service.saveConfig(root, 'frontend', { appId: 'new-front-app', appSecret: 'new-front-secret', publicSiteUrl: 'https://front.example.com', enabled: true })
    expect(f.rows.get('admin')).toEqual(admin)
    expect(f.prisma.aiFeishuBinding.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { configId: 'frontend' } }))
    expect(f.prisma.aiFeishuSession.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { configId: 'frontend' } }))
    expect(f.prisma.aiFeishuInvitation.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { configId: 'frontend', usedAt: null } }))
  })
  it('updating a URL or stopping the same App ID never revokes bindings', async () => {
    const f = fixture()
    await f.service.saveConfig(root, 'admin', { appId: 'admin-app', publicSiteUrl: 'https://new-admin.example.com', enabled: false })
    expect(f.prisma.aiFeishuBinding.updateMany).not.toHaveBeenCalled()
    expect(f.rows.get('frontend')?.enabled).toBe(true)
  })
  it('rejects the same App ID across robots before any state mutation', async () => {
    const f = fixture()
    await expect(f.service.saveConfig(root, 'admin', { appId: 'front-app', appSecret: 'secret', publicSiteUrl: 'https://admin.example.com', enabled: true })).rejects.toThrow(/不同的 App ID/)
    expect(f.prisma.aiFeishuConfig.upsert).not.toHaveBeenCalled()
    expect(f.prisma.aiFeishuSession.updateMany).not.toHaveBeenCalled()
  })
  it('filters binding lists and blocks cross-robot unlink operations', async () => {
    const f = fixture()
    await f.service.bindings(root, 'frontend')
    expect(f.prisma.aiFeishuBinding.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { configId: 'frontend' } }))
    await expect(f.service.unbind(root, 'frontend', 'admin-binding')).rejects.toThrow(/不属于此机器人/)
    expect(f.prisma.aiFeishuBinding.update).not.toHaveBeenCalled()
  })
})
