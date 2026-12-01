import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import type { CurrentUser } from '../auth/current-user'
import { requiredBaseUpdatedAt, staleWrite } from '../common/optimistic-concurrency'
import { PrismaService } from '../prisma/prisma.service'

const registration = z.object({
  carrier: z.enum(['shunfeng', 'zhongtong', 'yuantong', 'shentong', 'yunda', 'jtexpress', 'jd', 'ems', 'youzhengguonei', 'debangkuaidi', 'other']),
  trackingNumber: z.string().trim().regex(/^[A-Za-z0-9-]{5,50}$/).transform((value) => value.toUpperCase()),
  senderName: z.string().trim().min(1).max(120),
  senderPhone: z.string().trim().max(40),
  samples: z.array(z.string().trim().min(1).max(120)).min(1).max(50),
  note: z.string().trim().max(500)
})

const pageSize = 25

@Injectable()
export class ExpressSamplesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(frontendUserId: string, keyword: string, status: string, page: number) {
    const term = keyword.trim().slice(0, 120)
    const where: Prisma.ExpressSampleWhereInput = {
      frontendUserId,
      ...(status === 'pending' ? { receivedAt: null } : status === 'received' ? { receivedAt: { not: null } } : {}),
      ...(term ? {
        OR: [
          { trackingNumber: { contains: term, mode: 'insensitive' } },
          { senderName: { contains: term, mode: 'insensitive' } },
          { senderPhone: { contains: term } }
        ]
      } : {})
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.expressSample.findMany({
        where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: (page - 1) * pageSize, take: pageSize
      }),
      this.prisma.expressSample.count({ where })
    ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead })
    return { rows, total }
  }

  async create(frontendUserId: string, payload: unknown) {
    const data = this.parse(payload)
    try {
      return await this.prisma.expressSample.create({ data: { ...data, frontendUserId } })
    } catch (error) {
      this.rethrowDuplicate(error)
    }
  }

  async update(frontendUserId: string, id: string, payload: unknown, baseUpdatedAt?: string) {
    const data = this.parse(payload)
    const updatedAt = requiredBaseUpdatedAt(baseUpdatedAt)
    const where = { id, frontendUserId }
    try {
      const rows = await this.prisma.expressSample.updateManyAndReturn({
        where: { ...where, updatedAt, receivedAt: null }, data
      })
      if (rows[0]) return rows[0]
      const current = await this.prisma.expressSample.findFirst({ where })
      if (!current) throw new NotFoundException('快递登记不存在')
      if (current.receivedAt) throw new ConflictException('该运单已确认收样')
      staleWrite(current)
    } catch (error) {
      this.rethrowDuplicate(error)
    }
  }

  async confirm(user: CurrentUser, id: string, baseUpdatedAt?: string) {
    const updatedAt = requiredBaseUpdatedAt(baseUpdatedAt)
    const where = { id, frontendUserId: user.dataOwnerId }
    const rows = await this.prisma.expressSample.updateManyAndReturn({
      where: { ...where, updatedAt, receivedAt: null },
      data: { receivedAt: new Date(), receivedById: user.id, receivedByName: user.username || user.account }
    })
    if (rows[0]) return rows[0]
    const current = await this.prisma.expressSample.findFirst({ where })
    if (!current) throw new NotFoundException('快递登记不存在')
    if (current.receivedAt) return current
    staleWrite(current)
  }

  private parse(payload: unknown) {
    const parsed = registration.safeParse(payload)
    if (!parsed.success) throw new BadRequestException('请检查快递公司、运单号、寄件人和样品信息')
    return parsed.data
  }

  private rethrowDuplicate(error: unknown): never {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      throw new ConflictException('这家快递公司的运单号已登记')
    }
    throw error
  }
}
