import { catalog } from '../ai.catalog';
import { calculationRules, type Definition } from './automation.schema';
import type { AutomationReport } from './automation-report.service';
const plain = (v: unknown) => String(v ?? '').replace(/[\\`*_\[\]<>|]/g, ' ');
export function scheduleText(s: Definition['schedule']) { return (s.type === 'daily' ? '每天' : s.type === 'weekly' ? '每周' + s.weekdays.map(n => ['', '一', '二', '三', '四', '五', '六', '日'][n]).join('、') : s.type === 'monthly' ? s.day === 'last' ? '每月最后一天' : `每月 ${s.day} 日（不存在的日期跳过）` : s.date) + ' ' + s.time + '（北京时间）'; }
export function reviewText(draft: {
    definition: Definition;
    accounts: Record<string, string>;
    requirements: {
        resource: string;
        label?: string;
        fields: string[];
    }[];
    nextRuns: Date[];
    destinations: {
        name: string;
    }[];
    modelName?: string;
}) {
    const d = draft.definition, field = (r: string, f: string) => catalog.find(c => c.key === r)?.fields.find(x => x.key === f)?.label || f;
    const ops = { eq: '等于', ne: '不等于', gt: '大于', gte: '大于等于', lt: '小于', lte: '小于等于', contains: '包含' };
    const layout = d.layout ? [`报告排版：${d.layout.title}
${d.layout.sections.map(s => `${s.title}（${s.presentation === 'list' ? '列表' : '表格'}）`).join('、')}
${({ first: '摘要置顶', last: '摘要置底', hidden: '隐藏摘要' })[d.layout.summaryPosition]}`] : [];
    return [`任务：${d.name}`, `数据账号：${Object.values(draft.accounts).join('、')}`, `报告类型：${d.kind === 'report' ? '检测及收入账单双口径' : d.kind === 'sample_payment' ? '检测样品与费用状态统计' : d.kind === 'overdue' ? `当前未结款样品满 ${d.overdueDays} 天` : '自定义组合统计'}`, `统计期间：${({ yesterday: '昨天', previous_week: '上周一至周日', previous_month: '上个自然月', current: '当前状态' })[d.period]}`, `运行时间：${scheduleText(d.schedule)}`, `接下来执行：${draft.nextRuns.map(t => new Date(t).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })).join('；')}`, `使用模型：${draft.modelName || d.modelId}`, `接收位置：${draft.destinations.map(x => x.name).join('、')}`, `菜单及依赖字段：\n${draft.requirements.map(r => `${r.label}：${r.fields.map(f => field(r.resource, f)).join('、')}`).join('\n')}`, ...d.steps.filter(s => !s.metrics).map(s => `${catalog.find(c => c.key === s.resource)?.label}：${s.scope === 'all' ? '全部当前记录' : '按统计期间'}；全部满足 ${s.filters.map(f => `${field(s.resource, f.field)} ${ops[f.op]} ${f.value}`).join('、') || '无额外条件'}；分组 ${s.groupBy.map(f => field(s.resource, f)).join('、') || '按账号'}；求和 ${s.sumFields.map(f => field(s.resource, f)).join('、') || '无'}；同时计数`), `发送条件：${d.sendWhen === 'nonempty' ? '仅有匹配数据时发送' : '无数据也发送'}`, ...layout, ...calculationRules(d).map(rule => [rule.title, ...rule.lines].join('\n')), `AI 说明要求：${d.instructions}`, '群报告对群内成员可见。核对并启用后持续自动运行；修改范围、规则、时间或接收位置需再次确认。'].map(plain).join('\n\n');
}
// Always retain the complete aggregate. Only detail rows may be omitted; never cut a report mid-number.
export function reportCardText(report: AutomationReport) {
    const row = (s: AutomationReport['sections'][number], r: (string | number)[]) => r.map((v, i) => `${plain(s.columns[i])}：${plain(v)}`).join(' · ');
    let text = `${plain(report.period)}\n生成于 ${plain(report.computedAt)}\n`;
    const summary = report.summary ? '\nAI 说明：\n' + plain(report.summary) + '\n' : '';
    if (report.summaryPosition === 'first') text += summary;
    for (const s of report.sections) {
        text += `\n${plain(s.title)}\n`;
        const totals = s.totals ? Object.entries(s.totals).map(([k, v]) => `${plain(k)}：${plain(v)}`).join('；') + '\n' : '';
        if (s.totalsPosition !== 'last') text += totals;
        // Templates have at most 20 accounts + one total, all of which are aggregate rows.
        if (!s.totals)
            text += s.rows.map(r => row(s, r)).join('\n') + '\n';
        else
            text += `共 ${s.groupCount ?? s.rows.length} 个分组；完整分账号及分组结果请登录查看。\n`;
        if (s.totalsPosition === 'last') text += totals;
        if (!s.rows.length)
            text += '无匹配数据。\n';
    }
    text += '\n' + report.notes.map(plain).join('\n');
    if (!report.summaryPosition || report.summaryPosition === 'last') text += summary;
    if (Buffer.byteLength(text) > 22000)
        throw new Error('完整汇总超出飞书卡片大小，请拆分任务');
    for (const s of report.sections.filter(s => s.totals)) {
        const details = s.rows.slice(0, 3).map(r => row(s, r)).join('\n');
        const extra = `\n${plain(s.title)}（前 ${Math.min(3, s.rows.length)} 行明细）\n${details}`;
        if (Buffer.byteLength(text + extra) <= 24000)
            text += extra;
    }
    return text;
}
