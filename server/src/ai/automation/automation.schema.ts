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
export const stepSchema = z.object({
    resource: z.string().refine(v => catalog.some(c => c.key === v && c.admin && !c.rootOnly), '不支持的业务菜单'),
    fields: z.array(z.string().max(80)).min(1).max(30),
    scope: z.enum(['period', 'all']).default('period'),
    filters: z.array(z.object({ field: z.string().max(80), op: z.enum(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'contains']), value: scalar }).strict()).max(12).default([]),
    groupBy: z.array(z.string().max(80)).max(3).default([]),
    sumFields: z.array(z.string().max(80)).max(10).default([])
}).strict();
export const definitionSchema = z.object({
    name: z.string().trim().min(1).max(80),
    kind: z.enum(['report', 'overdue', 'custom']),
    ownerIds: z.array(z.string().min(1).max(100)).min(1).max(20).refine(v => new Set(v).size === v.length, '账号不能重复'),
    schedule: scheduleSchema,
    period: z.enum(['yesterday', 'previous_week', 'previous_month', 'current']),
    overdueDays: z.number().int().min(1).max(3650).default(30),
    steps: z.array(stepSchema).max(6).default([]),
    sendWhen: z.enum(['always', 'nonempty']).default('always'),
    modelId: z.string().min(1).max(100),
    destinationIds: z.array(z.string().min(1).max(100)).min(1).max(5).refine(v => new Set(v).size === v.length),
    instructions: z.string().trim().max(1500).default('用中文简要说明统计结果，不推测原因。')
}).strict().superRefine((v, ctx) => {
    if (v.kind === 'custom' && !v.steps.length)
        ctx.addIssue({ code: 'custom', message: '自定义任务需要至少一个读取步骤' });
    if (v.kind !== 'custom' && v.steps.length)
        ctx.addIssue({ code: 'custom', message: '模板任务不能追加隐含读取步骤' });
    if (v.kind === 'overdue' && v.period !== 'current')
        ctx.addIssue({ code: 'custom', message: '欠款提醒使用当前未结款状态' });
    if (v.kind !== 'overdue' && v.period === 'current')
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
    for (const s of v.steps) {
        const entry = catalog.find(c => c.key === s.resource);
        for (const key of [...s.fields, ...s.groupBy, ...s.sumFields, ...s.filters.map(f => f.field)])
            if (!entry?.fields.some(f => f.key === key && !key.startsWith('actions.')))
                ctx.addIssue({ code: 'custom', message: '读取步骤包含未开放字段' });
    }
});
export type Definition = z.infer<typeof definitionSchema>;
export type Schedule = z.infer<typeof scheduleSchema>;
const dateDependencies: Partial<Record<Resource, string[]>> = { expenses: ['paymentDate'], schedules: ['date'], attendance: ['date'], leaves: ['startDate', 'endDate'], commissions: ['date'], bonuses: ['date'], payroll: ['month'], prepaidRecharges: ['rechargeDate'], prepaidConsumptions: ['sheetDate'], medicineInbounds: ['occurredOn'], medicineOutbounds: ['occurredOn'], abnormal: ['date'], sampleChangeRequests: ['date'], income: ['date'], reportsSamples: ['date'], reportsFinance: ['date'], unsettled: ['date'], monthlyDaily: ['date'] };
export function requirements(d: Definition): {
    resource: Resource;
    fields: string[];
}[] {
    if (d.kind === 'report')
        return [{ resource: 'samples', fields: [...labDetectionInputFields.map(f => 'inputs.' + f), 'inputs.price'] }, { resource: 'income', fields: ['date', 'sampleCount', 'totalAmount'] }];
    if (d.kind === 'overdue')
        return [{ resource: 'unsettled', fields: ['date', 'customer', 'amount', 'paymentStatus', 'sampleNumber'] }];
    return d.steps.map(s => ({ resource: s.resource as Resource, fields: [...new Set([...s.fields, ...s.groupBy, ...s.sumFields, ...s.filters.map(f => f.field), ...(s.scope === 'period' ? dateDependencies[s.resource as Resource] || [] : [])])] }));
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
