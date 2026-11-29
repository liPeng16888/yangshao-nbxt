import { z } from 'zod';
import { catalog, type Resource } from '../ai.catalog';
import { labDetectionInputFields } from '../../common/lab';
import { queryScope } from '../ai-query';
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => { const d = new Date(v + 'T00:00:00Z'); return Number.isFinite(+d) && d.toISOString().slice(0, 10) === v; }, '日期不存在');
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
export const scheduleSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('once'), date, time }).strict(),
    z.object({ type: z.literal('daily'), time }).strict(),
    z.object({ type: z.literal('weekly'), time, weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7) }).strict(),
    z.object({ type: z.literal('monthly'), time, day: z.union([z.number().int().min(1).max(31), z.literal('last')]) }).strict()
]);
const scalar = z.union([z.string().max(200), z.number().finite(), z.boolean(), z.null()]);
const displayTitle = z.string().trim().min(1).max(100);
export const reportLayoutSchema = z.object({
    title: displayTitle,
    summaryPosition: z.enum(['first', 'last', 'hidden']),
    sections: z.array(z.object({
        section: z.number().int().min(1).max(6),
        title: displayTitle,
        presentation: z.enum(['table', 'list']),
        totalsPosition: z.enum(['first', 'last']).default('first'),
        columnOrder: z.array(z.number().int().min(1).max(25)).max(25).optional()
    }).strict()).min(1).max(6)
}).strict();
const fieldName = z.string().min(1).max(80);
const metricId = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/);
const metricIdentity = { id: metricId, label: z.string().trim().min(1).max(60) };
const metricSchema = z.discriminatedUnion('type', [
    z.object({ ...metricIdentity, type: z.literal('count'), field: fieldName.optional(), missing: z.boolean().optional() }).strict(),
    z.object({ ...metricIdentity, type: z.literal('sum'), field: fieldName }).strict(),
    z.object({ ...metricIdentity, type: z.literal('average'), field: fieldName }).strict(),
    z.object({ ...metricIdentity, type: z.literal('share'), of: metricId }).strict()
]);
export const stepSchema = z.object({
    resource: z.string().refine(v => catalog.some(c => c.key === v && c.admin && !c.rootOnly), '不支持的业务菜单'),
    fields: z.array(z.string().max(80)).min(1).max(30),
    scope: z.enum(['period', 'all']).default('period'),
    filters: z.array(z.object({ field: z.string().max(80), op: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains']), value: scalar }).strict()).max(12).default([]),
    groupBy: z.array(z.string().max(80)).max(3).default([]),
    sumFields: z.array(z.string().max(80)).max(10).default([]),
    samplePopulation: z.literal('detected').optional(),
    accountGrouping: z.enum(['per_account', 'combined']).optional(),
    metrics: z.array(metricSchema).min(1).max(16).optional(),
    orderBy: z.array(z.object({ metric: metricId, direction: z.enum(['asc', 'desc']) }).strict()).min(1).max(3).optional(),
    limit: z.number().int().min(1).max(1000).optional()
}).strict();
export const definitionSchema = z.object({
    name: z.string().trim().min(1).max(80),
    kind: z.enum(['report', 'sample_payment', 'sample_revenue', 'overdue', 'custom']),
    ownerIds: z.array(z.string().min(1).max(100)).min(1).max(20).refine(v => new Set(v).size === v.length, '账号不能重复'),
    schedule: scheduleSchema,
    period: z.enum(['yesterday', 'previous_week', 'previous_month', 'current']),
    overdueDays: z.number().int().min(1).max(3650).default(30),
    steps: z.array(stepSchema).max(6).default([]),
    sendWhen: z.enum(['always', 'nonempty']).default('always'),
    modelId: z.string().min(1).max(100),
    destinationIds: z.array(z.string().min(1).max(100)).min(1).max(5).refine(v => new Set(v).size === v.length),
    instructions: z.string().trim().max(1500).default(''),
    layout: reportLayoutSchema.optional()
}).strict().superRefine((v, ctx) => {
    if (v.layout) {
        const specs = reportSectionSpecs(v);
        const selections = v.layout.sections.map(section => section.section);
        if (selections.length !== specs.length || new Set(selections).size !== specs.length || selections.some(index => index > specs.length))
            ctx.addIssue({ code: 'custom', path: ['layout', 'sections'], message: '排版必须为每个统计分区指定一次展示方式' });
        for (const section of v.layout.sections) {
            const order = section.columnOrder, width = specs[section.section - 1]?.columns.length;
            if (order && (order.length !== width || new Set(order).size !== width || order.some(index => index > (width || 0))))
                ctx.addIssue({ code: 'custom', path: ['layout', 'sections'], message: '列顺序必须包含该分区的每一列，且不能重复' });
        }
    }
    if (v.kind === 'custom' && !v.steps.length)
        ctx.addIssue({ code: 'custom', message: '自定义任务需要至少一个读取步骤' });
    if (v.kind !== 'custom' && v.steps.length)
        ctx.addIssue({ code: 'custom', message: '此统计类型不支持追加读取步骤' });
    if (v.kind === 'overdue' && v.period !== 'current')
        ctx.addIssue({ code: 'custom', message: '欠款提醒使用当前未结款状态' });
    if (v.kind !== 'overdue' && v.period === 'current' && !(v.kind === 'custom' && v.steps.every(step => step.scope === 'all')))
        ctx.addIssue({ code: 'custom', message: '请选择明确的统计期间；无日期菜单可在读取步骤中选择全部当前记录' });
    for (const s of v.steps) {
        try {
            if (s.scope === 'all') {
                if (queryScope(s.resource as Resource).startDate)
                    throw new Error();
            }
            else
                queryScope(s.resource as Resource, undefined, { startDate: '2026-01-01', endDate: '2026-01-01' });
        }
        catch {
            ctx.addIssue({ code: 'custom', message: '日期菜单必须按统计期间查询；无日期菜单请显式选择全部当前记录' });
        }
    }
    for (const [index, s] of v.steps.entries()) {
        const issue = (message: string) => ctx.addIssue({ code: 'custom', path: ['steps', index], message });
        const entry = catalog.find(c => c.key === s.resource);
        for (const key of stepFields(s)) {
            if (!entry?.fields.some(f => f.key === key && !key.startsWith('actions.')))
                issue('读取步骤包含未开放字段');
        }
        if (s.samplePopulation && s.resource !== 'samples') issue('仅检测主表支持筛选实际检测样品');
        if (!s.metrics) {
            if (s.accountGrouping || s.samplePopulation || s.orderBy || s.limit) issue('组合统计需要明确配置指标');
            continue;
        }
        if (s.sumFields.length) issue('组合统计的求和应放在指标中');
        const byId = new Map(s.metrics.map(metric => [metric.id, metric]));
        if (byId.size !== s.metrics.length || new Set(s.metrics.map(metric => metric.label)).size !== s.metrics.length)
            issue('指标的编号与显示名称各自必须唯一');
        for (const metric of s.metrics) {
            if (metric.type === 'count' && metric.missing && !metric.field) issue('统计缺失值时必须指定字段');
            if (metric.type === 'share') {
                const source = byId.get(metric.of);
                if (source?.type !== 'count' && source?.type !== 'sum') issue('占比必须引用本分区的计数或求和指标');
            }
        }
        if (s.orderBy?.some(order => !byId.has(order.metric))) issue('排序必须引用本分区的指标');
        if (s.limit && !s.orderBy?.length) issue('限制排名条数时必须指定排序指标');
    }
});
type Step = z.infer<typeof stepSchema>;
function stepFields(step: Step) {
    return [...new Set([
        ...step.fields, ...step.groupBy, ...step.sumFields, ...step.filters.map(f => f.field),
        ...((step.metrics ?? []).flatMap(metric => 'field' in metric && metric.field ? [metric.field] : [])),
        ...(step.samplePopulation === 'detected' ? labDetectionInputFields.map(f => 'inputs.' + f) : [])
    ])];
}
export type Definition = z.infer<typeof definitionSchema>;
export type Schedule = z.infer<typeof scheduleSchema>;
export function reportSectionSpecs(d: Pick<Definition, 'kind' | 'overdueDays' | 'steps'>) {
    if (d.kind === 'report')
        return [{ title: '检测与收入账单双口径', columns: ['账号', '检测样品数', '检测样品金额（元）', '未填金额样品数', '账单样品数', '收入账单金额（元）'] }];
    if (d.kind === 'sample_revenue')
        return [
            { title: '检测样品与总收入', columns: ['账号', '检测样品数', '总收入（元）', '其中充值款（元）', '样品平均单价（元）'] },
            { title: '按费用状态统计', columns: ['费用状态', '检测样品数', '计入总收入的样品金额（元）', '样品平均单价（元）'] }
        ];
    if (d.kind === 'sample_payment')
        return [
            { title: '检测样品汇总', columns: ['账号', '检测样品数', '样品总金额（元）', '平均单价（元）', '未填金额样品数'] },
            { title: '按费用状态汇总（所选账号合计）', columns: ['费用状态', '检测样品数', '样品总金额（元）', '未填金额样品数'] }
        ];
    if (d.kind === 'overdue')
        return [{ title: `满 ${d.overdueDays} 天的未结款样品`, columns: ['账号', '付款客户', '样品数', '金额（元）', '最早样品日期', '最长账龄（天）'] }];
    return d.steps.map(step => {
        const entry = catalog.find(c => c.key === step.resource);
        const label = (field: string) => entry?.fields.find(f => f.key === field)?.label || field;
        if (step.metrics)
            return { title: entry?.label || step.resource, columns: [...(step.accountGrouping === 'combined' ? [] : ['账号']), ...step.groupBy.map(label), ...step.metrics.map(metric => metric.label)] };
        return { title: entry?.label || step.resource, columns: ['账号', ...step.groupBy.map(label), '记录数', ...step.sumFields.flatMap(field => [label(field) + '合计', label(field) + '有效值数量'])] };
    });
}
export const sampleRevenueNotes = [
    '总收入为非预存款样品登记金额加有效充值实付金额。赠送、期初余额和已冲正充值不计入。',
    '预存款消费只计样品数，金额和平均单价均排除。平均单价按已填金额的非预存款样品计算，充值款不参与平均。'
];

export function calculationRules(d: Definition) {
    if (d.kind === 'sample_revenue') return [{ title: '检测样品与收入统计口径', lines: sampleRevenueNotes }];
    if (d.kind === 'sample_payment') return [{ title: '检测样品与费用状态', lines: [
        '统计所选账号内有检测输入的样品，排除空白预留行。',
        '总金额累加已填写的样品金额。平均单价按已填金额样品数计算，0 元计入，缺失金额另列。',
        '费用状态使用统计时的当前状态，按所选账号合并计算各状态的数量与金额。'
    ] }];
    return d.steps.flatMap((step, index) => {
        if (!step.metrics) return [];
        const entry = catalog.find(menu => menu.key === step.resource);
        const field = (key: string) => entry?.fields.find(item => item.key === key)?.label || key;
        const op = { eq: '等于', ne: '不等于', gt: '大于', gte: '大于等于', lt: '小于', lte: '小于等于', contains: '包含' };
        const names = new Map(step.metrics.map(metric => [metric.id, metric.label]));
        const title = d.layout?.sections.find(section => section.section === index + 1)?.title ?? entry?.label ?? step.resource;
        const lines = [
            `数据来自「${entry?.label ?? step.resource}」，${step.scope === 'all' ? '使用全部当前记录' : '按草稿所列统计期间取数'}。`,
            ...(step.samplePopulation === 'detected' ? ['只计已有检测输入的样品，排除空白预留行。'] : []),
            ...(step.filters.length
                ? [`同时满足 ${step.filters.map(filter => `「${field(filter.field)}」${op[filter.op]}${filter.value === null ? '空值' : `「${String(filter.value)}」`}`).join('、')}。`]
                : ['无额外筛选条件。']),
            `${step.accountGrouping === 'combined' ? '所选账号合并统计' : '按账号分别统计'}${step.groupBy.length ? `，再按${step.groupBy.map(field).join('、')}分组` : ''}。`,
            ...step.metrics.map(metric => {
                if (metric.type === 'share') return `${metric.label}按本组「${names.get(metric.of)}」除以本分区全部匹配记录的该指标，分母为零时显示“—”。`;
                if (metric.type === 'sum') return `${metric.label}汇总「${field(metric.field)}」的有效数值，跳过空值。`;
                if (metric.type === 'average') return `${metric.label}使用「${field(metric.field)}」的有效数值计算平均，计入 0，排除空值，无有效数据时显示“—”。`;
                return metric.field ? `${metric.label}统计「${field(metric.field)}」${metric.missing ? '为空' : '已填写'}的记录数。` : `${metric.label}等于匹配记录的条数。`;
            }),
            ...(step.orderBy?.length ? [`按${step.orderBy.map(order => `「${names.get(order.metric)}」${order.direction === 'asc' ? '升序' : '降序'}`).join('、')}排列${step.limit ? `，展示前 ${step.limit} 组，合计和占比仍以全部匹配记录计算` : ''}。`] : [])
        ];
        return [{ title, lines }];
    });
}
const dateDependencies: Partial<Record<Resource, string[]>> = { expenses: ['paymentDate'], schedules: ['date'], attendance: ['date'], leaves: ['startDate', 'endDate'], commissions: ['date'], bonuses: ['date'], payroll: ['month'], prepaidRecharges: ['rechargeDate'], prepaidConsumptions: ['sheetDate'], medicineInbounds: ['occurredOn'], medicineOutbounds: ['occurredOn'], abnormal: ['date'], sampleChangeRequests: ['date'], income: ['date'], reportsSamples: ['date'], reportsFinance: ['date'], unsettled: ['date'], monthlyDaily: ['date'] };
export function requirements(d: Definition): {
    resource: Resource;
    fields: string[];
}[] {
    if (d.kind === 'report')
        return [{ resource: 'samples', fields: [...labDetectionInputFields.map(f => 'inputs.' + f), 'inputs.price'] }, { resource: 'income', fields: ['date', 'sampleCount', 'totalAmount'] }];
    if (d.kind === 'sample_payment' || d.kind === 'sample_revenue') {
        const sampleFields = [...labDetectionInputFields.map(f => 'inputs.' + f), 'inputs.price', 'inputs.paymentStatus'];
        return [
            { resource: 'samples', fields: sampleFields },
            ...(d.kind === 'sample_revenue' ? [{ resource: 'prepaidRecharges' as const, fields: ['rechargeDate', 'paidAmount', 'isOpeningBalance', 'reversedAt'] }] : [])
        ];
    }
    if (d.kind === 'overdue')
        return [{ resource: 'unsettled', fields: ['date', 'customer', 'amount', 'paymentStatus', 'sampleNumber'] }];
    return d.steps.map(s => ({ resource: s.resource as Resource, fields: [...new Set([...stepFields(s), ...(s.scope === 'period' ? dateDependencies[s.resource as Resource] || [] : [])])] }));
}
export const beijingDate = (at: Date) => new Date(+at + 8 * 3600000).toISOString().slice(0, 10);
export const shiftDay = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
export function periodRange(period: Definition['period'], at: Date) {
    const today = beijingDate(at);
    if (period === 'current')
        return undefined;
    if (period === 'yesterday') {
        const day = shiftDay(today, -1);
        return { startDate: day, endDate: day };
    }
    if (period === 'previous_week') {
        const dow = new Date(today + 'T00:00:00Z').getUTCDay() || 7;
        const end = shiftDay(today, -dow);
        return { startDate: shiftDay(end, -6), endDate: end };
    }
    const end = shiftDay(today.slice(0, 7) + '-01', -1);
    return { startDate: end.slice(0, 7) + '-01', endDate: end };
}
function matches(s: Schedule, day: string) {
    const dt = new Date(day + 'T00:00:00Z');
    return s.type === 'once' ? day === s.date : s.type === 'daily' ? true : s.type === 'weekly' ? s.weekdays.includes(dt.getUTCDay() || 7) : s.day === 'last' ? shiftDay(day, 1).slice(0, 7) !== day.slice(0, 7) : dt.getUTCDate() === s.day;
}
export function nextTimes(s: Schedule, after: Date, count = 3) {
    const out: Date[] = [];
    if (s.type === 'once') {
        const at = new Date(s.date + 'T' + s.time + ':00+08:00');
        return at > after ? [at] : [];
    }
    for (let day = beijingDate(after), i = 0; i < 3700 && out.length < count; i++, day = shiftDay(day, 1))
        if (matches(s, day)) {
            const at = new Date(day + 'T' + s.time + ':00+08:00');
            if (at > after)
                out.push(at);
        }
    return out;
}
export function dueTimes(s: Schedule, from: Date, now: Date) {
    const out: Date[] = [];
    if (from > now)
        return out;
    if (s.type === 'once')
        return [from];
    for (let day = beijingDate(from); day <= beijingDate(now); day = shiftDay(day, 1))
        if (matches(s, day)) {
            const at = new Date(day + 'T' + s.time + ':00+08:00');
            if (at >= from && at <= now)
                out.push(at);
        }
    return out;
}
export const valueAt = (row: Record<string, any>, field: string): unknown => field.split('.').reduce<any>((v, k) => v?.[k], row);
export function matchesFilter(row: Record<string, any>, f: z.infer<typeof stepSchema>['filters'][number]) {
    const v = valueAt(row, f.field), expected = f.value;
    if (f.op === 'eq')
        return v === expected;
    if (f.op === 'ne')
        return v !== expected;
    if (f.op === 'contains')
        return typeof v === 'string' && typeof expected === 'string' && v.includes(expected);
    if ((typeof v !== 'number' && typeof v !== 'string') || typeof v !== typeof expected)
        return false;
    const comparison = typeof v === 'number' ? v - (expected as number) : v === expected ? 0 : v < (expected as string) ? -1 : 1;
    return f.op === 'gt' ? comparison > 0 : f.op === 'gte' ? comparison >= 0 : f.op === 'lt' ? comparison < 0 : comparison <= 0;
}
