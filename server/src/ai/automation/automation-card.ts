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
飞书推送使用统一的手机纵向版`] : [];
    return [`任务：${d.name}`, `数据账号：${Object.values(draft.accounts).join('、')}`, `报告类型：${d.kind === 'report' ? '检测及收入账单双口径' : d.kind === 'sample_revenue' ? '检测样品与充值收入' : d.kind === 'sample_payment' ? '检测样品与费用状态统计' : d.kind === 'overdue' ? `当前未结款样品满 ${d.overdueDays} 天` : '自定义组合统计'}`, `统计期间：${({ yesterday: '昨天', previous_week: '上周一至周日', previous_month: '上个自然月', current: '当前状态' })[d.period]}`, `运行时间：${scheduleText(d.schedule)}`, `接下来执行：${draft.nextRuns.map(t => new Date(t).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' })).join('；')}`, `使用模型：${draft.modelName || d.modelId}`, `接收位置：${draft.destinations.map(x => x.name).join('、')}`, `菜单及依赖字段：\n${draft.requirements.map(r => `${r.label}：${r.fields.map(f => field(r.resource, f)).join('、')}`).join('\n')}`, ...d.steps.filter(s => !s.metrics).map(s => `${catalog.find(c => c.key === s.resource)?.label}：${s.scope === 'all' ? '全部当前记录' : '按统计期间'}；全部满足 ${s.filters.map(f => `${field(s.resource, f.field)} ${ops[f.op]} ${f.value}`).join('、') || '无额外条件'}；分组 ${s.groupBy.map(f => field(s.resource, f)).join('、') || '按账号'}；求和 ${s.sumFields.map(f => field(s.resource, f)).join('、') || '无'}；同时计数`), `发送条件：${d.sendWhen === 'nonempty' ? '仅有匹配数据时发送' : '无数据也发送'}`, ...layout, ...calculationRules(d).map(rule => [rule.title, ...rule.lines].join('\n')), '群报告对群内成员可见。核对并启用后持续自动运行；修改范围、规则、时间或接收位置需再次确认。'].map(plain).join('\n\n');
}

const fieldText = (value: unknown) => String(value ?? '').replace(/[\r\n\t]+/g, ' ').trim() || '—';
const sectionRowLimit = 5;
type Section = AutomationReport['sections'][number];

function dimensions(section: Section): number[] {
    return section.dimensionColumns ?? section.columns.flatMap((label, index) =>
        /^(账号|费用状态|付款状态|付款客户|客户)$/.test(label) ||
        Boolean(section.totals && !(label in section.totals) && index === 0) ? [index] : []);
}

export function mobileReport(report: AutomationReport, rowLimit = sectionRowLimit) {
    const period = report.period.replace(/^(\d{4}-\d{2}-\d{2}) 至 \1$/, '$1');
    return {
        title: fieldText(report.title), period,
        sourceAccounts: report.sourceAccounts?.map(fieldText), notes: report.mobileNotes,
        sections: report.hasData ? report.sections.map(section => {
            const indices = dimensions(section);
            const rowLabel = (row: Section['rows'][number]) => indices.map(index => fieldText(row[index])).join(' / ');
            const totalIndex = section.totalRowIndex ?? (section.totals ? -1 : section.rows.findIndex(row => rowLabel(row) === '合计'));
            const totalRow = section.rows[totalIndex];
            const rows = section.rows.filter((_, index) => index !== totalIndex);
            const visible = rows.slice(0, rowLimit);
            const groupCount = section.groupCount ?? rows.length;
            const truncated = groupCount > visible.length;
            const entry = (row: Section['rows'][number]) => {
                const heading = rowLabel(row);
                const values = row.flatMap((value, index) => indices.includes(index) ? [] :
                    [`${fieldText(section.columns[index])}：${fieldText(value)}`]);
                return heading ? [heading, ...values].join('\n') : values.join('\n');
            };
            const blocks = visible.map(entry);
            const aggregate = section.totals && Object.entries(section.totals)
                .map(([label, value]) => `${fieldText(label)}：${fieldText(value)}`).join('\n');
            // A single account row and its identical total only need one set of numbers.
            const repeatedTotal = totalRow && rows.length === 1 && visible.length === 1 &&
                rows[0].every((value, index) => indices.includes(index) || value === totalRow[index]);
            if (totalRow && !repeatedTotal) {
                if (section.totalsPosition === 'last') blocks.push(entry(totalRow));
                else blocks.unshift(entry(totalRow));
            } else if (truncated && aggregate) {
                if (section.totalsPosition === 'last') blocks.push('合计\n' + aggregate);
                else blocks.unshift('合计\n' + aggregate);
            }
            if (truncated) blocks.push(`展示 ${visible.length} / ${groupCount} 项，详情见完整报告。`);
            if (!blocks.length) blocks.push('此范围内没有匹配数据。');
            return { title: fieldText(section.title), blocks };
        }) : []
    };
}

export function mobileReportCard(report: AutomationReport, url: string) {
    const text = (content: string) => ({ tag: 'div', text: { tag: 'plain_text', content } });
    const preview = (rowLimit: number) => {
        const content = mobileReport(report, rowLimit);
        return {
            schema: '2.0',
            header: { title: { tag: 'plain_text', content: content.title } },
            body: { direction: 'vertical', elements: [
                text(content.period),
                ...(content.sourceAccounts?.length ? [text(`数据来源账号：${content.sourceAccounts.join('、')}`)] : []),
                ...(content.sections.length ? content.sections.flatMap(section => [
                    { tag: 'hr' }, text(section.title), text(section.blocks.join('\n\n'))
                ]) : [text('此范围内没有匹配数据。')]),
                ...(content.notes?.length ? [text(content.notes.join('\n'))] : []),
                { tag: 'button', type: 'primary', text: { tag: 'plain_text', content: '登录查看完整报告' },
                    behaviors: [{ type: 'open_url', default_url: url }] }
            ] }
        };
    };
    for (const rowLimit of [sectionRowLimit, 3, 1, 0]) {
        const result = preview(rowLimit);
        if (Buffer.byteLength(JSON.stringify(result)) <= 24000) return result;
    }
    throw new Error('完整汇总超出飞书卡片大小，请拆分任务');
}
