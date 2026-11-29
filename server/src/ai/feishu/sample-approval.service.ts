import { BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable } from '@nestjs/common'
import { Prisma, type AiFeishuBinding, type LabSampleFeishuDelivery } from '@prisma/client'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { resolveCurrentUserIdentity } from '../../auth/current-user'
import { FIELD_LABELS, LabSampleChangeRequestsService } from '../../lab-sample-change-requests/lab-sample-change-requests.service'
import { PrismaService } from '../../prisma/prisma.service'
import { markdown, sampleApprovalToken, type FeishuInput, type Outbound, type Peer } from './feishu.types'
import type { FeishuTransport } from './feishu.transport'

type Detail = Awaited<ReturnType<LabSampleChangeRequestsService['getForAdmin']>>
type Decision = 'approve' | 'reject'

const statusTitles = { PENDING: '待审核', APPROVED: '已同意', REJECTED: '已驳回', WITHDRAWN: '已撤回' }
const plain = (content: string) => ({ tag: 'plain_text', content })
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const clean = (value: unknown, limit = 130) => markdown(
  (typeof value === 'string' || typeof value === 'number' ? String(value) : '')
    .replace(/(?<!\d)(\d{3})[ -]?(\d{4})[ -]?(\d{4})(?!\d)/g, '$1****$3')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '［邮箱已隐藏］')
    .replace(/https?:\/\/\S+/gi, '［链接已隐藏］')
    .trim().slice(0, limit) || '未填写'
)

function signature(id: string, decision: Decision) {
  const secret = process.env.AI_API_KEY_SECRET
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error('Missing Feishu encryption configuration')
  return createHmac('sha256', secret).update(`sample-approval:${id}:${decision}`).digest('base64url')
}

function detailButton(site: string, requestId: string) {
  const link = new URL('/admin/todos', site)
  link.searchParams.set('requestId', requestId)
  return { tag: 'button', text: plain('查看后台详情'), behaviors: [{ type: 'open_url', default_url: link.toString() }] }
}

function approvalCard(detail: Detail, account: string, site: string, delivery: LabSampleFeishuDelivery): Outbound {
  const old = record(record(detail.sourceSnapshot).inputs)
  const changes = Object.entries(record(detail.requestedChanges)).map(([field, value]) => {
    const before = field === 'payerCustomer' ? old.customerText : field === 'prepaidMember' ? old.prepaidMemberPhone : old[field]
    const after = field === 'payerCustomer' ? record(value).customerText : field === 'prepaidMember' ? record(value).phone : value
    const label = FIELD_LABELS[field]
    return label ? `${label}：${clean(before)} → ${clean(after)}` : ''
  }).filter(Boolean)
  const summary = [
    `数据账号：${clean(account)}`,
    `样品：${detail.date} 第 ${detail.blockIndex} 个 · ${clean(detail.sampleName)}`,
    `申请原因：${clean(detail.reason, 500)}`,
    '', ...changes
  ].join('\n')
  const button = (decision: Decision, label: string) => ({
    tag: 'button', text: plain(label), type: decision === 'approve' ? 'primary' : 'danger',
    behaviors: [{ type: 'callback', value: { token: `sample:${delivery.id}:${decision}:${signature(delivery.id, decision)}` } }]
  })
  return {
    type: 'card',
    content: {
      schema: '2.0', config: { update_multi: true, enable_forward: false },
      header: { title: plain('样品修改申请 · 待审核') },
      body: { elements: [
        { tag: 'markdown', content: summary },
        detailButton(site, detail.id),
        { ...button('approve', '同意'), confirm: { title: plain('同意样品修改'), text: plain('将按申请内容修改样品，并按现有规则处理费用。确认同意？') } },
        { tag: 'form', name: 'sampleReject', elements: [
          { tag: 'input', name: 'reviewRemark', required: true, max_length: 500, placeholder: plain('填写驳回原因') },
          { ...button('reject', '提交驳回'), name: 'submitRejection', form_action_type: 'submit' }
        ] }
      ] }
    }
  }
}

@Injectable()
export class SampleApprovalService {
  constructor(private readonly prisma: PrismaService, private readonly requests: LabSampleChangeRequestsService) {}

  private async actor(binding: AiFeishuBinding, db: Prisma.TransactionClient = this.prisma) {
    const row = await db.user.findUnique({ where: { id: binding.userId }, select: { permissionVersion: true } })
    if (!row) throw new ForbiddenException('后台账号已失效')
    const actor = await resolveCurrentUserIdentity(db, binding.userId, row.permissionVersion)
    if (!binding.enabled || binding.revokedAt || binding.roleSnapshot !== actor.role ||
      binding.ownerSnapshot !== actor.dataOwnerId || !['ROOT_ADMIN', 'SUB_ADMIN'].includes(actor.role)) {
      throw new ForbiddenException('后台身份已变化，请重新绑定')
    }
    return actor
  }

  async review(peer: Peer, input: FeishuInput): Promise<Outbound[]> {
    const match = sampleApprovalToken.exec(input.actionToken || '')
    if (!match || peer.configId !== 'admin') throw new ForbiddenException('审批卡片无效')
    const [, id, rawDecision, supplied] = match
    const decision = rawDecision as Decision
    if (!timingSafeEqual(Buffer.from(signature(id, decision)), Buffer.from(supplied)))
      throw new ForbiddenException('审批卡片无效')

    const delivery = await this.prisma.labSampleFeishuDelivery.findUnique({ where: { id }, include: { notice: true } })
    if (!delivery?.messageId || delivery.messageId !== input.cardMessageId || delivery.notice.appId !== peer.appId)
      throw new ForbiddenException('审批卡片不属于当前会话')

    const getBinding = async (db: Prisma.TransactionClient) => {
      const config = await db.aiFeishuConfig.findUnique({ where: { id: 'admin' } })
      const binding = await db.aiFeishuBinding.findUnique({ where: { id: delivery.bindingId } })
      if (!config?.enabled || !config.sampleApprovalsEnabled || config.appId !== peer.appId ||
        !binding || binding.revision !== delivery.bindingRevision || binding.configId !== 'admin' ||
        binding.appId !== peer.appId || binding.tenantKey !== peer.tenantKey ||
        binding.openId !== peer.openId || binding.chatId !== peer.chatId) {
        throw new ForbiddenException('审批卡片已失效或不属于当前身份')
      }
      return binding
    }
    const binding = await getBinding(this.prisma)
    const actor = await this.actor(binding)
    const detail = await this.requests.getForAdmin(actor, delivery.requestId)
    const response = (status: Detail['status']) => [{ type: 'text' as const, content: `样品修改申请${statusTitles[status]}。` }]
    if (detail.status !== 'PENDING') return response(detail.status)
    const reviewRemark = input.reviewRemark?.trim()
    if (decision === 'reject' && (!reviewRemark || reviewRemark.length > 500))
      throw new BadRequestException('请填写 1 至 500 字的驳回原因')

    const authority = { assertCurrent: async (tx: Prisma.TransactionClient) => {
      await tx.$queryRaw`SELECT "id" FROM "AiFeishuConfig" WHERE "id" = 'admin' FOR SHARE`
      await tx.$queryRaw`SELECT "id" FROM "AiFeishuBinding" WHERE "id" = ${binding.id} FOR SHARE`
      await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${actor.id} FOR SHARE`
      const latest = await this.actor(await getBinding(tx), tx)
      if (latest.permissionVersion !== actor.permissionVersion)
        throw new ForbiddenException('后台审批权限已变化，请重新核对')
    } }
    try {
      const result = decision === 'approve'
        ? await this.requests.approveForAdmin(actor, delivery.requestId, {}, authority)
        : await this.requests.rejectForAdmin(actor, delivery.requestId, { reviewRemark }, authority)
      return response(result.status)
    } catch (error) {
      if (error instanceof ConflictException) {
        const latest = await this.requests.getForAdmin(actor, delivery.requestId)
        if (latest.status !== 'PENDING') return response(latest.status)
      }
      throw error
    }
  }

  async tick(transport: Pick<FeishuTransport, 'send' | 'updateCard'>) {
    const notice = await this.prisma.labSampleFeishuNotice.findFirst({
      where: { nextAttemptAt: { lte: new Date() } }, orderBy: { nextAttemptAt: 'asc' },
      include: { request: { include: { frontendUser: { select: { account: true, username: true } } } }, deliveries: true }
    })
    if (!notice) return
    const config = await this.prisma.aiFeishuConfig.findUnique({ where: { id: 'admin' } })
    if (!config?.enabled) return
    const request = notice.request
    let failed = false

    if (notice.appId === config.appId && request.status === 'PENDING' && config.sampleApprovalsEnabled) {
      const bindings = await this.prisma.aiFeishuBinding.findMany({
        where: { configId: 'admin', appId: config.appId, enabled: true, revokedAt: null, roleSnapshot: { in: ['ROOT_ADMIN', 'SUB_ADMIN'] } },
        orderBy: [{ roleSnapshot: 'asc' }, { id: 'asc' }]
      })
      const visitedChats = new Set<string>()
      for (const binding of bindings) {
        const chat = JSON.stringify([binding.tenantKey, binding.openId, binding.chatId])
        if (visitedChats.has(chat)) continue
        try {
          const actor = await this.actor(binding)
          const detail = await this.requests.getForAdmin(actor, request.id)
          if (detail.status !== 'PENDING') break
          visitedChats.add(chat)
          const existing = notice.deliveries.find(row => row.bindingId === binding.id && row.bindingRevision === binding.revision)
          if (existing?.messageId) continue
          // Recheck the feature and recipient immediately before sending.
          const latest = await this.prisma.aiFeishuConfig.findUnique({ where: { id: 'admin' } })
          const activeBinding = await this.prisma.aiFeishuBinding.findUnique({ where: { id: binding.id } })
          if (!latest?.enabled || !latest.sampleApprovalsEnabled || latest.appId !== notice.appId) break
          if (!activeBinding?.enabled || activeBinding.revokedAt || activeBinding.revision !== binding.revision) continue
          const delivery = existing || await this.prisma.labSampleFeishuDelivery.upsert({
            where: { requestId_bindingId_bindingRevision: { requestId: request.id, bindingId: binding.id, bindingRevision: binding.revision } },
            create: { requestId: request.id, bindingId: binding.id, bindingRevision: binding.revision }, update: {}
          })
          const account = request.frontendUser.username || request.frontendUser.account
          const messageId = await transport.send(binding.chatId, approvalCard(detail, account, latest.publicSiteUrl, delivery), `sample-approval:${delivery.id}`)
          if (!messageId) throw new Error('FEISHU_MESSAGE_ID_MISSING')
          await this.prisma.labSampleFeishuDelivery.update({ where: { id: delivery.id }, data: { messageId, sentAt: new Date() } })
        } catch (error) {
          if (!(error instanceof HttpException) || ![401, 403, 404].includes(error.getStatus())) failed = true
        }
      }
    } else if (notice.appId === config.appId && request.status !== 'PENDING') {
      for (const delivery of notice.deliveries) {
        if (!delivery.messageId || delivery.finalSynced) continue
        try {
          const canUpdate = !delivery.sentAt || Date.now() - delivery.sentAt.getTime() < 14 * 24 * 3600000
          if (canUpdate) await transport.updateCard(delivery.messageId, {
            type: 'card',
            content: {
              schema: '2.0', config: { update_multi: true, enable_forward: false },
              header: { title: plain(`样品修改申请 · ${statusTitles[request.status]}`) },
              body: { elements: [detailButton(config.publicSiteUrl, request.id)] }
            }
          })
          await this.prisma.labSampleFeishuDelivery.update({ where: { id: delivery.id }, data: { finalSynced: true } })
        } catch {
          failed = true
        }
      }
    }

    // A web review or withdrawal may have happened after this tick read the request.
    await this.prisma.labSampleFeishuNotice.updateMany({
      where: { requestId: notice.requestId, revision: notice.revision },
      data: failed
        ? { attempts: { increment: 1 }, nextAttemptAt: new Date(Date.now() + Math.min(3600000, 5000 * 2 ** Math.min(notice.attempts, 10))) }
        : { nextAttemptAt: null, attempts: 0 }
    })
  }
}
