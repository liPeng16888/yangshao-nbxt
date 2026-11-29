import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AiReadService } from '../ai-read.service';
import type { CurrentUser } from '../../auth/current-user';
import { hasLabDetectionInput } from '../../common/lab';
import { createCalculation } from './automation-calculation';
import { catalog, type Resource } from '../ai.catalog';
import { beijingDate, matchesFilter, periodRange, reportSectionSpecs, requirements, sampleRevenueNotes, valueAt, type Definition } from './automation.schema';
export interface AutomationReport {
    title: string;
    period: string;
    computedAt: string;
    hasData: boolean;
    summary?: string;
    summaryPosition?: 'first' | 'last' | 'hidden';
    notes: string[];
    sourceAccounts?: string[];
    mobileNotes?: string[];
    sections: {
        title: string;
        columns: string[];
        rows: (string | number)[][];
        totals?: Record<string, string | number>;
        groupCount?: number;
        dimensionColumns?: number[];
        totalRowIndex?: number;
        presentation?: 'table' | 'list';
        totalsPosition?: 'first' | 'last';
    }[];
}
function applyLayout(report: AutomationReport, definition: Definition): AutomationReport {
    const { layout } = definition;
    report.sections.forEach((section, i) => {
        const step = definition.steps[i];
        const dimensionCount = definition.kind === 'overdue' ? 2 : definition.kind === 'custom'
            ? (step.accountGrouping === 'combined' ? 0 : 1) + step.groupBy.length : 1;
        section.dimensionColumns = Array.from({ length: dimensionCount }, (_, index) => index);
        if ((definition.kind === 'report' || ['sample_payment', 'sample_revenue'].includes(definition.kind) && i === 0) && section.rows.length)
            section.totalRowIndex = section.rows.length - 1;
    });
    if (!layout) return report;
    return {
        ...report,
        title: layout.title,
        summaryPosition: 'hidden',
        sections: layout.sections.map(({ section, title, presentation, totalsPosition, columnOrder }) => {
            const source = report.sections[section - 1];
            const order = columnOrder?.map(index => index - 1);
            const moveTotal = source.totalRowIndex !== undefined && totalsPosition === 'first';
            const rows = moveTotal
                ? [source.rows[source.rows.length - 1], ...source.rows.slice(0, -1)]
                : source.rows;
            return {
                ...source, title, presentation, totalsPosition, rows,
                totalRowIndex: moveTotal ? 0 : source.totalRowIndex,
                dimensionColumns: order ? source.dimensionColumns?.map(index => order.indexOf(index)) : source.dimensionColumns,
                ...(order ? { columns: order.map(index => source.columns[index]), rows: rows.map(row => order.map(index => row[index])) } : {})
            };
        })
    };
}

export function layoutPreview(d: Definition, sourceAccounts?: string[]): AutomationReport | undefined {
    if (!d.layout) return undefined;
    const sample = (columns: string[]) => columns.map((column, index) =>
        (index === 0 ? '示例账号' : /日期/.test(column) ? '示例日期' : /数量|样品数|记录数|账龄/.test(column) ? 8 : /金额|合计/.test(column) ? '160.00' : '示例值'));
    return applyLayout({
        title: d.name, period: '统计期间示意', computedAt: '', hasData: true, sourceAccounts,
        ...(d.kind === 'sample_revenue' ? { mobileNotes: sampleRevenueNotes } : {}),
        sections: reportSectionSpecs(d).map((spec, index) => {
            const example = sample(spec.columns);
            if (d.kind === 'sample_revenue') {
                return { ...spec, rows: index === 0
                    ? [['示例账号', 9, '660.00', '500.00', '20.00'], ['合计', 9, '660.00', '500.00', '20.00']]
                    : [['已结款', 8, '160.00', '20.00'], ['预存款', 1, '0.00', '—']] };
            }
            if (d.kind === 'sample_payment') {
                return { ...spec, rows: index === 0
                    ? [['示例账号', 8, '160.00', '20.00', 0], ['合计', 8, '160.00', '20.00', 0]]
                    : [['已结款', 5, '100.00', 0], ['未结款', 3, '60.00', 0]] };
            }
            const step = d.steps[index];
            if (step?.metrics) {
                const values = step.metrics.map(metric => ({ count: 8, sum: '160.00', average: '20.00', share: '100.00%' })[metric.type]);
                const dimensions = [...(step.accountGrouping === 'combined' ? [] : ['示例账号']), ...step.groupBy.map(() => '示例分组')];
                return { ...spec, rows: [[...dimensions, ...values]], totals: Object.fromEntries(step.metrics.map((metric, i) => [metric.label, values[i]])) };
            }
            const rows = d.kind === 'report' ? [example, ['合计', ...example.slice(1)]] : [example];
            const totals: Record<string, string | number> | undefined = d.kind === 'overdue' ? { 客户分组数: 1, 样品数: 8, 金额: '160.00' } :
                d.kind === 'custom' ? { 记录数: 8, ...Object.fromEntries(spec.columns.filter(column => column.endsWith('合计')).map(column => [column, '160.00'])) } : undefined;
            return { ...spec, rows, totals };
        }),
        notes: ['此处使用示例数据展示已选排版。']
    }, d);
}
@Injectable()
export class AutomationReportService {
    constructor(private readonly reads: AiReadService) { }
    async generate(user: CurrentUser, d: Definition, scheduled: Date, runId: string, names: Record<string, string>, sourceAccounts = Object.values(names)): Promise<AutomationReport> {
        const range = periodRange(d.period, scheduled);
        const report: AutomationReport = { title: d.name, period: range ? `${range.startDate} 至 ${range.endDate}` : `截至 ${beijingDate(scheduled)}`, computedAt: new Date().toISOString(), hasData: false, sections: [], notes: [], sourceAccounts };
        const sectionSpecs = reportSectionSpecs(d);
        const needed = requirements(d);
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
            report.sections.push({ ...sectionSpecs[0], rows: [...rows].map(([id, a]) => display(names[id] || id, a)).concat([display('合计', total)]) });
            report.hasData = total.detected > 0 || total.incomeCount > 0 || !total.income.isZero();
            report.notes.push('检测数量按已有检测输入判定，空预留行不计；缺失金额不作为已确认的零。收入账单包含有效充值实付金额、预存款消费不重复计入，收入账单金额不代表实收现金。');
        }
        else if (d.kind === 'sample_payment' || d.kind === 'sample_revenue') {
            const includeRecharges = d.kind === 'sample_revenue';
            const statuses = ['已结款', '未结款', '月结款', '预存款', '未选择'];
            const empty = () => ({ count: 0, priced: 0, amount: new Prisma.Decimal(0) });
            const perAccount = new Map(d.ownerIds.map(id => [id, empty()]));
            const perStatus = new Map(statuses.map(status => [status, empty()]));
            const total = empty();
            await read('samples', requirements(d)[0].fields, (row, owner) => {
                const inputs = row.inputs || {};
                if (!hasLabDetectionInput(inputs)) return;
                const status = perStatus.has(inputs.paymentStatus) ? inputs.paymentStatus : '未选择';
                const amount = (!includeRecharges || status !== '预存款') && typeof inputs.price === 'number' && Number.isFinite(inputs.price)
                    ? new Prisma.Decimal(inputs.price).toDecimalPlaces(2) : undefined;
                for (const bucket of [total, perAccount.get(owner)!, perStatus.get(status)!]) {
                    bucket.count++;
                    if (amount !== undefined) {
                        bucket.priced++;
                        bucket.amount = bucket.amount.plus(amount);
                    }
                }
            });
            const recharges = new Map(d.ownerIds.map(id => [id, new Prisma.Decimal(0)]));
            let rechargeTotal = new Prisma.Decimal(0);
            if (includeRecharges) {
                await read('prepaidRecharges', needed[1].fields, (row, owner) => {
                    if (row.reversedAt || row.isOpeningBalance || typeof row.paidAmount !== 'number' || !Number.isFinite(row.paidAmount))
                        return;
                    const paid = new Prisma.Decimal(row.paidAmount).toDecimalPlaces(2);
                    recharges.set(owner, recharges.get(owner)!.plus(paid));
                    rechargeTotal = rechargeTotal.plus(paid);
                });
                report.mobileNotes = sampleRevenueNotes;
                report.notes.push(...sampleRevenueNotes);
            }
            const average = (bucket: typeof total) => bucket.priced ? bucket.amount.div(bucket.priced).toFixed(2) : '—';
            const accountRow = (name: string, bucket: typeof total, prepaid: Prisma.Decimal) => includeRecharges
                ? [name, bucket.count, bucket.amount.plus(prepaid).toFixed(2), prepaid.toFixed(2), average(bucket)]
                : [name, bucket.count, bucket.amount.toFixed(2), average(bucket), bucket.count - bucket.priced];
            const accountRows = [...perAccount].map(([id, bucket]) => accountRow(names[id] || id, bucket, recharges.get(id)!));
            report.sections.push(
                { ...sectionSpecs[0], rows: [...accountRows, accountRow('合计', total, rechargeTotal)] },
                { ...sectionSpecs[1], rows: [...perStatus].map(([status, bucket]) => [
                    status, bucket.count, bucket.amount.toFixed(2), includeRecharges ? average(bucket) : bucket.count - bucket.priced
                ]) }
            );
            report.hasData = total.count > 0 || !rechargeTotal.isZero();
            if (!includeRecharges)
                report.notes.push('只统计已有检测输入的样品。金额按样品登记金额计算。平均单价为总金额除以已填写有效金额的样品数，含 0 元，排除未填金额。费用状态按试算或运行时的当前记录归类。');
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
            report.sections.push({ ...sectionSpecs[0], rows: rows.map(r => [names[r.owner] || r.owner, r.customer, r.count, r.amount.toFixed(2), r.first, r.age]), totals: { 客户分组数: rows.length, 样品数: rows.reduce((s, r) => s + r.count, 0), 金额: rows.reduce((s, r) => s.plus(r.amount), new Prisma.Decimal(0)).toFixed(2) } });
            report.hasData = rows.length > 0;
            report.notes.push('仅当前未结款样品，不含月结款；按样品日期计算自然日账龄。同一账号的完整付款客户名称组合为一组，多客户样品不拆分或重复计款。');
        }
        else {
            // Sections reading the same data use one snapshot so a total agrees with its breakdown.
            const composed = new Map<number, ReturnType<typeof createCalculation>>();
            const batches = new Map<string, { resource: Resource; all: boolean; fields: Set<string>; indexes: number[] }>();
            for (const [index, step] of d.steps.entries()) {
                if (!step.metrics) continue;
                composed.set(index, createCalculation(step, step.metrics));
                const key = JSON.stringify([step.resource, step.scope]);
                let batch = batches.get(key);
                if (!batch) {
                    batch = { resource: step.resource as Resource, all: step.scope === 'all', fields: new Set(), indexes: [] };
                    batches.set(key, batch);
                }
                for (const field of needed[index].fields) batch.fields.add(field);
                batch.indexes.push(index);
            }
            for (const { resource, all, fields, indexes } of batches.values()) {
                const calculations = indexes.map(index => composed.get(index)!);
                await read(resource, [...fields], (row, owner) => {
                    for (const calculation of calculations) calculation.consume(row, owner);
                }, all);
            }
            for (const [index, step] of d.steps.entries()) {
                const calculation = composed.get(index);
                if (calculation) {
                    const { rows, totals, matched, groups } = calculation.finish(names);
                    report.sections.push({ ...sectionSpecs[index], rows, totals, groupCount: groups });
                    report.hasData ||= matched > 0;
                    if (step.limit && groups > rows.length)
                        report.notes.push(`${d.layout?.sections.find(section => section.section === index + 1)?.title ?? sectionSpecs[index].title}展示前 ${rows.length} 组，共 ${groups} 组，合计和占比覆盖全部匹配数据。`);
                    if (step.scope === 'all') report.notes.push(`${sectionSpecs[index].title}使用全部当前记录，不应用报告日期过滤。`);
                    continue;
                }
                const groups = new Map<string, {
                    owner: string;
                    keys: unknown[];
                    count: number;
                    sums: Prisma.Decimal[];
                    valid: number[];
                }>();
                let count = 0;
                await read(step.resource as Resource, needed[index].fields, (r, owner) => {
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
                report.sections.push({ ...sectionSpecs[index], rows: [...groups.values()].map(g => [names[g.owner] || g.owner, ...g.keys.map(v => typeof v === 'string' || typeof v === 'number' ? v : JSON.stringify(v)), g.count, ...g.sums.flatMap((v, i) => [v.toString(), g.valid[i]])]), totals: { 记录数: count } });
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
        return applyLayout(report, d);
    }
}
