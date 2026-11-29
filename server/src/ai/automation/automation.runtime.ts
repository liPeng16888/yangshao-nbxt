import { Injectable, ForbiddenException, HttpException, type OnApplicationBootstrap, type BeforeApplicationShutdown } from '@nestjs/common';
import { AiQueryChangedError } from '../ai-query';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { encryptAiKey, decryptAiKey } from '../ai.security';
import { AutomationService } from './automation.service';
import { AutomationReportService, type AutomationReport } from './automation-report.service';
import { AutomationFeishuService, DeliveryRejected } from './automation-feishu.service';
import { definitionSchema, dueTimes, nextTimes } from './automation.schema';
@Injectable()
export class AutomationRuntime implements OnApplicationBootstrap, BeforeApplicationShutdown {
    private timer?: ReturnType<typeof setInterval>;
    private running?: Promise<void>;
    private closing = false;
    private cleanedAt = 0;
    constructor(private readonly prisma: PrismaService, private readonly service: AutomationService, private readonly reports: AutomationReportService, private readonly feishu: AutomationFeishuService) { }
    onApplicationBootstrap() { this.timer = setInterval(() => { void this.tick().catch(() => { }); }, 15000); this.timer.unref(); }
    async beforeApplicationShutdown() { this.closing = true; clearInterval(this.timer); await this.running; }
    tick() { if (this.closing)
        return Promise.resolve(); if (!this.running)
        this.running = this.cycle().finally(() => { this.running = undefined; }); return this.running; }
    async schedule(now = new Date()) {
        const tasks = await this.prisma.aiAutomationTask.findMany({ where: { status: 'ACTIVE', deletedAt: null, nextRunAt: { lte: now } }, orderBy: { nextRunAt: 'asc' }, take: 100 });
        for (const task of tasks)
            await this.prisma.$transaction(async (tx) => {
                await tx.$queryRaw `SELECT "id" FROM "AiAutomationTask" WHERE "id"=${task.id} FOR UPDATE`;
                const t = await tx.aiAutomationTask.findUnique({ where: { id: task.id } });
                if (!t || t.status !== 'ACTIVE' || t.deletedAt || !t.nextRunAt || t.nextRunAt > now)
                    return;
                const d = definitionSchema.parse(t.definition), due = dueTimes(d.schedule, t.nextRunAt, now);
                await tx.aiAutomationRun.createMany({ skipDuplicates: true, data: due.map((at, i) => ({ taskId: t.id, taskVersion: t.version, scheduledFor: at, runKey: `scheduled:${t.id}:${t.version}:${at.toISOString()}`, definition: t.definition as Prisma.InputJsonValue, status: i === due.length - 1 ? 'PENDING' : 'MISSED', error: i === due.length - 1 ? null : '服务未按时执行，可手动补报' })) });
                await tx.aiAutomationTask.update({ where: { id: t.id }, data: { nextRunAt: nextTimes(d.schedule, now, 1)[0] || null } });
            });
    }
    async generateNext() {
        const now = new Date(), run = await this.prisma.aiAutomationRun.findFirst({ where: { OR: [{ status: 'PENDING' }, { status: 'RUNNING', leaseUntil: { lt: now } }] }, orderBy: { createdAt: 'asc' }, include: { task: true } });
        if (!run)
            return;
        const token = randomUUID(), claim = await this.prisma.aiAutomationRun.updateMany({ where: { id: run.id, OR: [{ status: 'PENDING' }, { status: 'RUNNING', leaseUntil: { lt: now } }] }, data: { status: 'RUNNING', leaseToken: token, leaseUntil: new Date(+now + 90000) } });
        if (!claim.count)
            return;
        const heartbeat = setInterval(() => { void this.prisma.aiAutomationRun.updateMany({ where: { id: run.id, status: 'RUNNING', leaseToken: token }, data: { leaseUntil: new Date(Date.now() + 90000) } }).catch(() => { }); }, 10000);
        heartbeat.unref();
        try {
            if (run.task.deletedAt || run.task.status !== 'ACTIVE' || run.task.version !== run.taskVersion)
                throw new ForbiddenException('任务已暂停、删除或修改');
            const d = definitionSchema.parse(run.definition), user = await this.service.actor(run.task.creatorId);
            if (user.role !== run.task.creatorRole)
                throw new ForbiddenException('任务创建者身份已变化');
            const auth = await this.service.validate(user, d, true);
            let report = await this.reports.generate(user, d, run.scheduledFor, run.id, auth.names);
            if (report.hasData || d.sendWhen === 'always')
                report = await this.service.narrate(user, d, report);
            const fresh = await this.service.validate(user, d, true);
            if (fresh.hash !== auth.hash)
                throw new ForbiddenException('报告生成期间授权发生变化');
            await this.prisma.$transaction(async (tx) => {
                await tx.$queryRaw `SELECT "id" FROM "AiAutomationTask" WHERE "id"=${run.taskId} FOR UPDATE`;
                const task = await tx.aiAutomationTask.findUnique({ where: { id: run.taskId } });
                if (task?.status !== 'ACTIVE' || task.deletedAt || task.version !== run.taskVersion)
                    throw new ForbiddenException('任务已暂停、删除或修改');
                const skip = !report.hasData && d.sendWhen === 'nonempty';
                const saved = await tx.aiAutomationRun.updateMany({ where: { id: run.id, status: 'RUNNING', leaseToken: token }, data: { status: skip ? 'SKIPPED' : 'READY', authorityHash: auth.hash, reportCipher: encryptAiKey(JSON.stringify(report)), expiresAt: new Date(Date.now() + 90 * 86400000), leaseToken: null, leaseUntil: null, error: null } });
                if (!saved.count)
                    throw new Error('LEASE_LOST');
                if (!skip)
                    await tx.aiAutomationDelivery.createMany({ skipDuplicates: true, data: auth.targets.map(t => ({ runId: run.id, destinationId: t.id, chatId: t.chatId, appId: t.appId })) });
            });
            await this.service.audit(user.id, 'AUTOMATION_GENERATED', { taskId: run.taskId, runId: run.id, scheduledFor: run.scheduledFor.toISOString() });
        }
        catch (e) {
            const authority = e instanceof HttpException && [401, 403, 404].includes(e.getStatus()) || e instanceof AiQueryChangedError;
            const message = authority ? e.message : e instanceof Error && /查询|统计|字段|范围|分组/.test(e.message) ? e.message : '报告生成失败，请检查数据范围和服务状态';
            await this.prisma.aiAutomationRun.updateMany({ where: { id: run.id, leaseToken: token }, data: { status: 'FAILED', error: message, leaseToken: null, leaseUntil: null } });
            if (authority)
                await this.prisma.aiAutomationTask.updateMany({ where: { id: run.taskId, version: run.taskVersion, status: 'ACTIVE' }, data: { status: 'BLOCKED', nextRunAt: null, lastError: message } });
        }
        finally {
            clearInterval(heartbeat);
        }
    }
    async deliverNext() {
        // A crash after the remote side accepted a message cannot be called a definite failure.
        const stale = await this.prisma.aiAutomationDelivery.findMany({ where: { status: 'SENDING', sendingAt: { lt: new Date(Date.now() - 120000) } }, select: { id: true, runId: true } });
        if (stale.length) {
            await this.prisma.aiAutomationDelivery.updateMany({ where: { id: { in: stale.map(s => s.id) }, status: 'SENDING' }, data: { status: 'UNKNOWN', error: '发送结果不确定，请先在飞书核实' } });
            await this.prisma.aiAutomationRun.updateMany({ where: { id: { in: stale.map(s => s.runId) }, status: { in: ['READY', 'PARTIAL'] } }, data: { status: 'PARTIAL' } });
        }
        const item = await this.prisma.aiAutomationDelivery.findFirst({ where: { status: 'PENDING', nextAttemptAt: { lte: new Date() } }, orderBy: { nextAttemptAt: 'asc' }, include: { run: { include: { task: true } } } });
        if (!item)
            return;
        const claim = await this.prisma.aiAutomationDelivery.updateMany({ where: { id: item.id, status: 'PENDING' }, data: { status: 'SENDING', sendingAt: new Date(), attempts: { increment: 1 } } });
        if (!claim.count)
            return;
        let attempted = false;
        try {
            const { run } = item, t = run.task, d = definitionSchema.parse(run.definition);
            if (t.status !== 'ACTIVE' || t.deletedAt || t.version !== run.taskVersion)
                throw new ForbiddenException('任务已暂停、删除或修改');
            if (!run.reportCipher || !run.expiresAt || run.expiresAt <= new Date())
                throw new ForbiddenException('报告正文已过保留期');
            const user = await this.service.actor(t.creatorId);
            if (user.role !== t.creatorRole)
                throw new ForbiddenException('任务创建者身份已变化');
            const a = await this.service.validate(user, d, true), target = a.targets.find(x => x.id === item.destinationId);
            if (a.hash !== run.authorityHash || !target || target.chatId !== item.chatId || target.appId !== item.appId)
                throw new ForbiddenException('权限或接收位置已变化，已阻止旧报告发送');
            const report = JSON.parse(decryptAiKey(run.reportCipher)) as AutomationReport;
            attempted = true;
            const messageId = await this.feishu.send(item.chatId, item.appId, item.id, report, `task=${encodeURIComponent(t.id)}&run=${encodeURIComponent(run.id)}`);
            await this.prisma.aiAutomationDelivery.update({ where: { id: item.id }, data: { status: 'SENT', messageId, error: null } });
            // Delivery status is authoritative. An audit outage must never turn a known success into a resend.
            await this.service.audit(t.creatorId, 'AUTOMATION_SENT', { taskId: t.id, runId: run.id, deliveryId: item.id }).catch(() => { });
        }
        catch (e) {
            const authority = e instanceof ForbiddenException, uncertain = attempted && !(e instanceof DeliveryRejected) && !authority;
            const status = authority ? 'FAILED' : uncertain ? 'UNKNOWN' : item.attempts >= 5 ? 'FAILED' : 'PENDING';
            const error = authority ? e.message : uncertain ? '发送结果不确定，请先在飞书核实' : e instanceof DeliveryRejected ? e.message : status === 'FAILED' ? '推送重试次数已达上限，请检查服务状态' : '推送失败，正在重试已保存的报告';
            await this.prisma.aiAutomationDelivery.update({ where: { id: item.id }, data: { status, error, nextAttemptAt: new Date(Date.now() + Math.min(60000, 1000 * 2 ** item.attempts)) } });
            if (authority)
                await this.prisma.aiAutomationTask.updateMany({ where: { id: item.run.taskId, status: 'ACTIVE', version: item.run.taskVersion }, data: { status: 'BLOCKED', nextRunAt: null, lastError: error } });
        }
        const statuses = await this.prisma.aiAutomationDelivery.findMany({ where: { runId: item.runId }, select: { status: true } });
        const status = statuses.every(s => s.status === 'SENT') ? 'SENT' : statuses.some(s => ['FAILED', 'UNKNOWN'].includes(s.status)) ? 'PARTIAL' : 'READY';
        await this.prisma.aiAutomationRun.update({ where: { id: item.runId }, data: { status } });
    }
    private async cycle() {
        await this.schedule();
        await this.generateNext();
        for (let i = 0; i < 5 && !this.closing; i++)
            await this.deliverNext();
        if (Date.now() - this.cleanedAt > 3600000) {
            await this.prisma.aiAutomationRun.updateMany({ where: { expiresAt: { lte: new Date() }, reportCipher: { not: null } }, data: { reportCipher: null } });
            this.cleanedAt = Date.now();
        }
    }
}
