import {describe,expect,it} from 'vitest'
import {reactive} from 'vue'
import {frontendNavigation} from '../../src/config/frontendNavigation'
import {employeeAttendanceNavigation} from '../../admin/src/config/employeeAttendanceNavigation'
import {financeNavigationGroups} from '../../admin/src/config/financeNavigation'
import {prepaidNavigation} from '../../admin/src/config/prepaidNavigation'
import {menuCatalog} from '../../server/src/ai/ai-menu-catalog'
import {menuNodes,deniedGuards,selection,toggleEntries,toggleField} from './permissions'
const samples=menuCatalog.find(e=>e.key==='samples')!,employees=menuCatalog.find(e=>e.key==='employees')!
const webOnlyPaths = new Set([
  '/finance/customer-sample-stats', // Includes completed samples under the web report permission.
  '/express-samples' // Shipment registration is available only through the web workflow.
])
describe('AI menu-tree permission configuration',()=>{
  it('covers every AI-enabled frontend navigation leaf', () => {
    const paths = new Set(menuCatalog.map(entry => entry.frontend?.path))
    const leaves = frontendNavigation.flatMap(parent => parent.children || [parent])
    for (const leaf of leaves) {
      expect(paths.has(leaf.path), leaf.path).toBe(!webOnlyPaths.has(leaf.path))
    }
  })
  it('covers every backend navigation leaf and standalone menu',()=>{const paths=new Set(menuCatalog.map(c=>c.admin?.path));for(const path of [...employeeAttendanceNavigation.map(n=>n.path),...prepaidNavigation.map(n=>n.path),...financeNavigationGroups.flatMap(g=>g.children.map(n=>n.path)),'/data','/todos','/customer-overview','/medicine-inventory','/abnormal','/accounts','/ai-settings','/blacklist'])expect(paths.has(path),path).toBe(true)})
  it('builds first/second-level trees without exposing raw field lists by default', () => {
    const nodes = menuNodes(menuCatalog, 'frontend')
    const group = nodes.find(node => node.label === '数据计算')
    expect(group?.children?.map(node => node.label)).toEqual(['数据计算', '标样计算', '系数计算'])
    const expectedParents = frontendNavigation.filter(parent =>
      (parent.children || [parent]).some(leaf => !webOnlyPaths.has(leaf.path))
    )
    expect(nodes).toHaveLength(expectedParents.length)
  })
  it('selecting an entire parent grants every eligible child and field',()=>{const group=menuNodes(menuCatalog,'frontend').find(n=>n.label==='员工考勤')!;const next=toggleEntries(group.entries,[],'read',true,'frontend',new Set());expect(selection(group.entries,next,'read','frontend',new Set()).checked).toBe(true);expect(next.find(r=>r.resource==='payroll')).toBeDefined()})
  it('whole-menu writes also grant matching read fields, not calculated-result writes',()=>{const next=toggleEntries([samples],[],'write',true,'frontend',new Set());expect(next[0].writeFields).toContain('inputs.ironRaw');expect(next[0].readFields).toContain('inputs.ironRaw');expect(next[0].writeFields).not.toContain('results.iron')})
  it('field-level changes produce indeterminate parent state',()=>{const next=toggleField(samples,'inputs.ironRaw',[],'read',true,'frontend',new Set());expect(selection([samples],next,'read','frontend',new Set()).indeterminate).toBe(true)})
  it('unchecking read removes write access',()=>{const rules=toggleField(samples,'inputs.ironRaw',[],'write',true,'frontend',new Set());const next=toggleField(samples,'inputs.ironRaw',rules,'read',false,'frontend',new Set());expect(next[0].writeFields).toEqual([])})
  it('batch selection never authorizes a globally denied or fixed-private field',()=>{const denied=deniedGuards(menuCatalog,{samples:['inputs.ironRaw']});const next=toggleEntries([samples],[],'write',true,'frontend',denied);expect(next[0].readFields).not.toContain('inputs.ironRaw');expect(JSON.stringify(next)).not.toMatch(/parameterSnapshot|passwordHash|apiKeyCipher|sourceCode/)})
  it('denials apply across menus and to dependent financial aggregates',()=>{const denied=deniedGuards(menuCatalog,{samples:['inputs.price']});const income=menuCatalog.find(c=>c.key==='income')!,report=menuCatalog.find(c=>c.key==='reportsFinance')!;const next=toggleEntries([income,report],[],'read',true,'frontend',denied);expect(next[0].readFields).not.toContain('totalAmount');expect(next[1].readFields).not.toContain('profit');expect(next[1].readFields).toContain('expense')})
  it('clearing removes old grants even when a field is currently denied',()=>{const denied=deniedGuards(menuCatalog,{samples:['inputs.ironRaw']});const next=toggleEntries([samples],[{resource:'samples',readFields:['inputs.ironRaw'],writeFields:['inputs.ironRaw']}],'read',false,'frontend',denied);expect(next[0]).toMatchObject({readFields:[],writeFields:[]})})
  it('backend batch selection opens registration only, not detection or employee writes',()=>{const next=toggleEntries([samples,employees],[],'write',true,'admin',new Set());expect(next.find(r=>r.resource==='samples')!.writeFields).toEqual(['inputs.customerText','inputs.price','inputs.paymentStatus']);expect(next.find(r=>r.resource==='employees')!.writeFields).toEqual([]);const unsettled=menuCatalog.find(e=>e.key==='unsettled')!;const admin=toggleEntries([unsettled],[],'write',true,'admin',new Set())[0];expect(admin.writeFields).toEqual(['actions.remind'])})
  it('search matches menus and fields without changing hidden menus',()=>{const nodes=menuNodes(menuCatalog,'frontend','铁原始');const next=toggleEntries(nodes.flatMap(n=>n.entries),[],'read',true,'frontend',new Set());expect(next.some(r=>r.resource==='employees')).toBe(false)})
  it('does not mutate the saved rules when previewing batch changes',()=>{const original=[{resource:'samples',readFields:['inputs.ironRaw'],writeFields:[]}];toggleEntries([samples],original,'write',true,'frontend',new Set());expect(original[0].writeFields).toEqual([])})
  it('supports reactive Vue arrays used by actual settings forms',()=>{const original=reactive([{resource:'samples',readFields:['inputs.ironRaw'],writeFields:[] as string[]}]);const next=toggleEntries([samples],original,'write',true,'frontend',new Set());expect(next[0].writeFields).toContain('inputs.ironRaw');expect(original[0].writeFields).toEqual([])})
})
