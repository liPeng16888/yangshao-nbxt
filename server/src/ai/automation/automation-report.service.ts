import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AiReadService } from '../ai-read.service';
import type { CurrentUser } from '../../auth/current-user';
import { hasLabDetectionInput } from '../../common/lab';
import { catalog, type Resource } from '../ai.catalog';
import { beijingDate, matchesFilter, periodRange, requirements, valueAt, type Definition } from './automation.schema';
export interface AutomationReport {
    title: string;
    period: string;
    computedAt: string;
    hasData: boolean;
    summary?: string;
    notes: string[];
    sections: {
        title: string;
        columns: string[];
        rows: (string | number)[][];
        totals?: Record<string, string | number>;
    }[];
}
@Injectable()
export class AutomationReportService {
    constructor(private readonly reads: AiReadService) { }
    async generate(user: CurrentUser, d: Definition, scheduled: Date, runId: string, names: Record<string, string>): Promise<AutomationReport> {
        const range = periodRange(d.period, scheduled);
        const report: AutomationReport = { title: d.name, period: range ? `${range.startDate} 至 ${range.endDate}` : `截至 ${beijingDate(scheduled)}`, computedAt: new Date().toISOString(), hasData: false, sections: [], notes: [] };
        const context = { user, ownerId: [...d.ownerIds].sort()[0], ownerIds: [...d.ownerIds].sort(), conversationId: 'automation:' + runId, grants: {} };
        const read = async (resource: Resource, fields: string[], consume: (row: Record<string, any>, owner: string) => void, all = false) => {
            const result = await this.reads.aggregate(context, resource, all ? {} : range || {}, fields, consume);
            report.notes.push(...result.notes.filter(n => !n.includes('totals') && !n.includes('detected') && !n.includes('每页合计最多50条')));
            if (range && result.range?.startDate && (result.range.startDate !== range.startDate || result.range.endDate !== range.endDate))
                report.notes.push(`${catalog.find(c => c.key === resource)?.label}实际记账期间：${result.range.startDate} 至 ${result.range.endDate}。`);
        };
        if (d.kind === 'report') {
            const rows = new Map(d.ownerIds.map(id => [id, { detected: 0, missing: 0, price: new Prisma.Decimal(0), incomeCount: 0, income: new Prisma.Decimal(0) }]));
            await read('samples', requirements(d)[0].fields, (r, id) => { if (!hasLabDetectionInput(r.inputs || {}))
                return; const a = rows.get(id)!; a.detected++; if (typeof r.inputs.price === 'number' && Number.isFinite(r.inputs.price))
                a.price = a.price.plus(new Prisma.Decimal(r.inputs.price).toDecimalPlaces(2));
            else
                a.missing++; });
            await read('income', requirements(d)[1].fields, (r, id) => { const a = rows.get(id)!; a.incomeCount += Number(r.sampleCount) || 0; a.income = a.income.plus(new Prisma.Decimal(r.totalAmount || 0).toDecimalPlaces(2)); });
            const total = { detected: 0, missing: 0, price: new Prisma.Decimal(0), incomeCount: 0, income: new Prisma.Decimal(0) };
            for (const a of rows.values()) {
                total.detected += a.detected;
                total.missing += a.missing;
                total.price = total.price.plus(a.price);
                total.incomeCount += a.incomeCount;
                total.income = total.income.plus(a.income);
            }
            const display = (name: string, a: typeof total) => ([name, a.detected, a.price.toFixed(2), a.missing, a.incomeCount, a.income.toFixed(2)]);
            report.sections.push({ title: '检测与收入账单双口径', columns: ['账号', '检测样品数', '检测样品金额（元）', '未填金额样品数', '账单样品数', '收入账单金额（元）'], rows: [...rows].map(([id, a]) => display(names[id] || id, a)).concat([display('合计', total)]) });
            report.hasData = total.detected > 0 || total.incomeCount > 0 || !total.income.isZero();
            report.notes.push('检测数量按已有检测输入判定，空预留行不计；缺失金额不作为已确认的零。收入账单包含有效充值实付金额、预存款消费不重复计入，收入账单金额不代表实收现金。');
        }
        else if (d.kind === 'overdue') {
            const groups = new Map<string, {
                owner: string;
                customer: string;
                count: number;
                amount: Prisma.Decimal;
                first: string;
                age: number;
            }>();
            await read('unsettled', requirements(d)[0].fields, (r, owner) => {
                const age = Math.floor((Date.parse(beijingDate(scheduled) + 'T00:00:00Z') - Date.parse(r.date + 'T00:00:00Z')) / 86400000);
                if (r.paymentStatus !== '未结款' || !Number.isFinite(age) || age < d.overdueDays)
                    return;
                const customer = String(r.customer || '未填写付款客户'), key = JSON.stringify([owner, customer]);
                let g = groups.get(key);
                if (!g) {
                    g = { owner, customer, count: 0, amount: new Prisma.Decimal(0), first: r.date, age };
                    groups.set(key, g);
                }
                g.count++;
                g.amount = g.amount.plus(new Prisma.Decimal(r.amount).toDecimalPlaces(2));
                g.first = g.first < r.date ? g.first : r.date;
                g.age = Math.max(g.age, age);
            }, true);
            const rows = [...groups.values()].sort((a, b) => b.age - a.age);
            report.sections.push({ title: `满 ${d.overdueDays} 天的未结款样品`, columns: ['账号', '付款客户', '样品数', '金额（元）', '最早样品日期', '最长账龄（天）'], rows: rows.map(r => [names[r.owner] || r.owner, r.customer, r.count, r.amount.toFixed(2), r.first, r.age]), totals: { 客户分组数: rows.length, 样品数: rows.reduce((s, r) => s + r.count, 0), 金额: rows.reduce((s, r) => s.plus(r.amount), new Prisma.Decimal(0)).toFixed(2) } });
            report.hasData = rows.length > 0;
            report.notes.push('仅当前未结款样品，不含月结款；按样品日期计算自然日账龄。同一账号的完整付款客户名称组合为一组，多客户样品不拆分或重复计款。');
        }
        else {
            for (const step of d.steps) {
                const groups = new Map<string, {
                    owner: string;
                    keys: unknown[];
                    count: number;
                    sums: Prisma.Decimal[];
                    valid: number[];
                }>();
                let count = 0;
                await read(step.resource as Resource, requirements({ ...d, steps: [step] })[0].fields, (r, owner) => {
                    if (!step.filters.every(f => matchesFilter(r, f)))
                        return;
                    const keys = step.groupBy.map(f => valueAt(r, f) ?? null), key = JSON.stringify([owner, keys]);
                    let g = groups.get(key);
                    if (!g) {
                        if (groups.size >= 10000)
                            throw new BadRequestException('分组结果过大，请缩小任务范围');
                        g = { owner, keys, count: 0, sums: step.sumFields.map(() => new Prisma.Decimal(0)), valid: step.sumFields.map(() => 0) };
                        groups.set(key, g);
                    }
                    g.count++;
                    count++;
                    step.sumFields.forEach((f, i) => { const v = valueAt(r, f); if (v === null || v === undefined)
                        return; if (typeof v !== 'number' || !Number.isFinite(v))
                        throw new BadRequestException('求和字段不是有效数值，请调整统计字段'); g!.sums[i] = g!.sums[i].plus(new Prisma.Decimal(v)); g!.valid[i]++; });
                }, step.scope === 'all');
                const entry = catalog.find(c => c.key === step.resource)!, label = (f: string) => entry.fields.find(x => x.key === f)?.label || f;
                report.sections.push({ title: entry.label, columns: ['账号', ...step.groupBy.map(label), '记录数', ...step.sumFields.flatMap(f => [label(f) + '合计', label(f) + '有效值数量'])], rows: [...groups.values()].map(g => [names[g.owner] || g.owner, ...g.keys.map(v => typeof v === 'string' || typeof v === 'number' ? v : JSON.stringify(v)), g.count, ...g.sums.flatMap((v, i) => [v.toString(), g.valid[i]])]), totals: { 记录数: count } });
                report.hasData ||= count > 0;
                const section = report.sections.at(-1)!;
                for (const [i, f] of step.sumFields.entries())
                    section.totals![label(f) + '合计'] = [...groups.values()].reduce((n, g) => n.plus(g.sums[i]), new Prisma.Decimal(0)).toString();
                if (step.scope === 'all')
                    report.notes.push(entry.label + '：全部当前记录，不应用报告日期过滤。');
            }
        }
        report.notes.push('本报告按完整的所选授权范围统计，不受聊天明细每页条数限制；查询超限或未完成时整次失败，不发送部分合计。');
        report.notes = [...new Set(report.notes)];
        return report;
    }
}
