import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { monetaryFields } from '../ai-read.service';
import type { Resource } from '../ai.catalog';
import { hasLabDetectionInput } from '../../common/lab';
import { matchesFilter, valueAt, type Definition } from './automation.schema';

type Step = Definition['steps'][number];
type Metric = NonNullable<Step['metrics']>[number];
type Cell = string | number;
type Value = Prisma.Decimal | null;

const missing = (value: unknown) => value === null || value === undefined || value === '';
const displayGroup = (value: unknown) => missing(value) ? '未填写' :
    typeof value === 'number' || typeof value === 'string' ? value : JSON.stringify(value) ?? '未填写';

export function createCalculation(step: Step, metrics: Metric[]) {
    const base = metrics.filter(metric => metric.type !== 'share');
    const empty = () => base.map(() => ({ count: 0, sum: new Prisma.Decimal(0) }));
    type Stats = ReturnType<typeof empty>;
    const total = empty();
    const groups = new Map<string, { owner: string; keys: Cell[]; stats: Stats }>();
    let matched = 0;
    const byId = new Map(base.map((metric, index) => [metric.id, index]));
    const columns = new Map(metrics.map((metric, index) => [metric.id, index]));
    const money = monetaryFields[step.resource as Resource] ?? [];
    const combined = step.accountGrouping === 'combined';

    function consume(row: Record<string, unknown>, owner: string) {
        if (step.samplePopulation === 'detected' && !hasLabDetectionInput((row.inputs || {}) as Record<string, unknown>))
            return;
        if (!step.filters.every(filter => matchesFilter(row, filter))) return;
        const values = step.groupBy.map(field => {
            const value = valueAt(row, field);
            if (!missing(value)) return value;
            return step.resource === 'samples' && field === 'inputs.paymentStatus' ? '未选择' : null;
        });
        const key = JSON.stringify([combined ? '' : owner, values]);
        let group = groups.get(key);
        if (!group) {
            if (groups.size >= 10000) throw new BadRequestException('分组结果过大，请缩小任务范围');
            group = { owner, keys: values.map(displayGroup), stats: empty() };
            groups.set(key, group);
        }
        matched++;
        base.forEach((metric, index) => {
            const value = metric.field ? valueAt(row, metric.field) : undefined;
            const rowStats = [group.stats[index], total[index]];
            if (metric.type === 'count') {
                if (!metric.field || (metric.missing ? missing(value) : !missing(value)))
                    for (const stats of rowStats) stats.count++;
                return;
            }
            if (missing(value)) return;
            if (typeof value !== 'number' || !Number.isFinite(value))
                throw new BadRequestException(`「${metric.label}」需要数值字段，请调整计算口径`);
            const decimal = new Prisma.Decimal(value);
            const amount = money.includes(metric.field) ? decimal.toDecimalPlaces(2) : decimal;
            for (const stats of rowStats) {
                stats.count++;
                stats.sum = stats.sum.plus(amount);
            }
        });
    }

    const evaluateBase = (index: number, stats: Stats): Value => {
        const { count, sum } = stats[index];
        if (base[index].type === 'count') return new Prisma.Decimal(count);
        if (base[index].type === 'average') return count ? sum.div(count) : null;
        return sum;
    };
    const evaluate = (metric: Metric, stats: Stats): Value => {
        if (metric.type !== 'share') return evaluateBase(byId.get(metric.id)!, stats);
        const index = byId.get(metric.of)!;
        const denominator = evaluateBase(index, total)!;
        return denominator.isZero() ? null : evaluateBase(index, stats)!.div(denominator).times(100);
    };
    const format = (metric: Metric, value: Value): Cell => {
        if (value === null) return '—';
        if (metric.type === 'count') return value.toNumber();
        if (metric.type === 'share') return value.toFixed(2) + '%';
        return metric.type === 'average' || money.includes(metric.field) ? value.toFixed(2) : value.toString();
    };

    function finish(names: Record<string, string>) {
        const rows = [...groups.entries()].map(([key, group]) => ({ key, group, values: metrics.map(metric => evaluate(metric, group.stats)) }));
        const order = step.orderBy ?? [];
        if (order.length) rows.sort((a, b) => {
            for (const { metric, direction } of order) {
                const index = columns.get(metric)!;
                const left = a.values[index], right = b.values[index];
                if (left === null || right === null) {
                    if (left !== right) return left === null ? 1 : -1;
                    continue;
                }
                const comparison = left.comparedTo(right);
                if (comparison) return direction === 'asc' ? comparison : -comparison;
            }
            return a.key.localeCompare(b.key);
        });
        return {
            matched,
            rows: rows.slice(0, step.limit ?? rows.length).map(({ group, values }) => [
                ...(combined ? [] : [names[group.owner] || group.owner]),
                ...group.keys,
                ...metrics.map((metric, index) => format(metric, values[index]))
            ]),
            totals: Object.fromEntries(metrics.map(metric => [metric.label, format(metric, evaluate(metric, total))])),
            groups: rows.length
        };
    }
    return { consume, finish };
}
