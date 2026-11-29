type AutomationMetric = { id:string;label:string } & (
  { type:'count';field?:string;missing?:boolean } |
  { type:'sum'|'average';field:string } |
  { type:'share';of:string }
)
export interface AutomationDefinition {
  name:string;kind:'report'|'sample_payment'|'sample_revenue'|'overdue'|'custom';ownerIds:string[];
  schedule:{type:'once'|'daily'|'weekly'|'monthly';time:string;date?:string;weekdays?:number[];day?:number|'last'};
  period:'yesterday'|'previous_week'|'previous_month'|'current';overdueDays:number;
  steps:{resource:string;fields:string[];scope?:'period'|'all';filters:{field:string;op:string;value:string|number|boolean|null}[];groupBy:string[];sumFields:string[];samplePopulation?:'detected';accountGrouping?:'per_account'|'combined';metrics?:AutomationMetric[];orderBy?:{metric:string;direction:'asc'|'desc'}[];limit?:number}[];
  sendWhen:'always'|'nonempty';modelId:string;destinationIds:string[];instructions:string;
  layout?:{title:string;summaryPosition:'first'|'last'|'hidden';sections:{section:number;title:string;presentation:'table'|'list';totalsPosition:'first'|'last';columnOrder?:number[]}[]}
}
export interface FeishuAutomationPreview {title:string;period:string;sourceAccounts?:string[];notes?:string[];sections:{title:string;blocks:string[]}[]}
export interface AutomationDraft {id:string;conversationId?:string|null;taskId?:string|null;status:string;expiresAt:string;definition:AutomationDefinition;accounts:Record<string,string>;destinations:{id:string;name:string}[];requirements:{resource:string;label:string;fields:string[]}[];nextRuns:string[];timezone:string;warnings:string[];calculationRules?:{title:string;lines:string[]}[];preview?:AutomationReport;feishuPreview?:FeishuAutomationPreview}
export interface AutomationReport {title:string;period:string;computedAt:string;hasData:boolean;summary?:string;summaryPosition?:'first'|'last'|'hidden';notes:string[];sections:{title:string;columns:string[];rows:(string|number)[][];totals?:Record<string,string|number>;presentation?:'table'|'list';totalsPosition?:'first'|'last'}[]}
export const automationStatus=(s:string)=>({ACTIVE:'运行中',PAUSED:'已暂停',BLOCKED:'需处理',DELETED:'已删除',PENDING:'等待执行',RUNNING:'正在生成',READY:'等待推送',SENT:'推送成功',PARTIAL:'部分失败／待核实',FAILED:'失败',UNKNOWN:'待核实',MISSED:'漏执行',SKIPPED:'无匹配数据，未推送',CONFIRMED:'已启用'}[s]||s)
export const automationPeriod=(s:string)=>({yesterday:'昨天',previous_week:'上周一至周日',previous_month:'上个自然月',current:'当前状态'}[s]||s)
export function automationSchedule(s:AutomationDefinition['schedule']){return (s.type==='daily'?'每天':s.type==='weekly'?`每周 ${(s.weekdays||[]).map(n=>['','一','二','三','四','五','六','日'][n]).join('、')}`:s.type==='monthly'?s.day==='last'?'每月最后一天':`每月 ${s.day} 日（不存在的日期跳过）`:s.date||'指定日期')+' '+s.time+'（北京时间）'}
