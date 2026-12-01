import { createRouter, createWebHistory } from 'vue-router'
import LoginRegister from '@/views/auth/LoginRegister.vue'
import { rememberFeishuReturn, feishuLoginReturn } from '../../shared/ai/feishuReturn'
import { useMocks } from '@/utils/request'
import { canAccessPath, firstAllowedPath } from '@/config/frontendNavigation'
import { useAccessGuardStore } from '@/stores/accessGuard'
import { useAuthStore } from '@/stores/auth'
import { featureForPath, resolveAuthRedirect } from './guards'

export function prepaidRootRedirect(user: Parameters<typeof firstAllowedPath>[0]) {
  return firstAllowedPath(user, '/prepaid')
}

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: () => firstAllowedPath(useAuthStore().user) },
    { path: '/login', name: 'login', component: LoginRegister },
    ...['bind', 'access'].map(kind => ({
      path: `/ai/feishu/${kind}`,
      component: () => import('../../shared/ai/FeishuVerifyPage.vue'),
      props: { audience: 'frontend', mocks: useMocks, apiBase: import.meta.env.VITE_API_BASE_URL || '/api' },
      meta: { requiresAuth: true, customerNavigation: false }
    })),
    {
      path: '/',
      component: () => import('@/components/layout/AppLayout.vue'),
      meta: { requiresAuth: true },
      children: [
        { path: 'data', name: 'data', component: () => import('@/views/dashboard/LabDataPage.vue'), meta: { title: '数据计算', requiresAuth: true, frontendPermission: 'DATA_MAIN' } },
        {
          path: 'data/standard-sample',
          name: 'standardSampleCalculation',
          component: () => import('@/views/dashboard/StandardSampleCalculationPage.vue'),
          meta: { title: '标样计算', requiresAuth: true, frontendPermission: 'DATA_STANDARD_SAMPLE' }
        },
        {
          path: 'data/coefficient',
          name: 'coefficientCalculation',
          component: () => import('@/views/dashboard/CoefficientCalculationPage.vue'),
          meta: { title: '系数计算', requiresAuth: true, frontendPermission: 'DATA_COEFFICIENT' }
        },
        { path: 'lab-report', redirect: () => firstAllowedPath(useAuthStore().user, '/lab-report') },
        {
          path: 'lab-report/image-template',
          name: 'labReportImageTemplate',
          component: () => import('@/views/dashboard/LabReportPage.vue'),
          meta: { title: '化验报告', requiresAuth: true, frontendPermission: 'LAB_REPORT_IMAGE_TEMPLATE' }
        },
        {
          path: 'lab-report/sms-template',
          name: 'labReportSmsTemplate',
          component: () => import('@/views/dashboard/LabReportPage.vue'),
          meta: { title: '化验报告', requiresAuth: true, frontendPermission: 'LAB_REPORT_SMS_TEMPLATE' }
        },
        { path: 'express-samples', name: 'expressSamples', component: () => import('@/views/dashboard/ExpressSamplesPage.vue'), meta: { title: '快递样品登记', requiresAuth: true, frontendPermission: 'EXPRESS_SAMPLES' } },
        { path: 'employee-attendance', redirect: '/employee-attendance/schedules' },
        { path: 'employee-attendance/overview', redirect: '/employee-attendance/schedules' },
        { path: 'employee-attendance/employees', name: 'employeeAttendanceEmployees', component: () => import('@/views/dashboard/employee-attendance/EmployeeDirectoryPage.vue'), meta: { title: '员工档案', requiresAuth: true, frontendPermission: 'ATTENDANCE_EMPLOYEES' } },
        { path: 'employee-attendance/schedules', name: 'employeeAttendanceSchedules', component: () => import('@/views/dashboard/employee-attendance/EmployeeSchedulesPage.vue'), meta: { title: '排班考勤概览', requiresAuth: true, frontendPermission: 'ATTENDANCE_SCHEDULES' } },
        { path: 'employee-attendance/records', name: 'employeeAttendanceRecords', component: () => import('@/views/dashboard/employee-attendance/EmployeeAttendanceRecordsPage.vue'), meta: { title: '考勤记录', requiresAuth: true, frontendPermission: 'ATTENDANCE_RECORDS' } },
        { path: 'employee-attendance/leave', name: 'employeeAttendanceLeave', component: () => import('@/views/dashboard/employee-attendance/EmployeeLeavePage.vue'), meta: { title: '请假管理', requiresAuth: true, frontendPermission: 'ATTENDANCE_LEAVE' } },
        { path: 'employee-attendance/compensation', name: 'employeeAttendanceCompensation', component: () => import('@/views/dashboard/employee-attendance/EmployeeCompensationPage.vue'), meta: { title: '提成与奖金', requiresAuth: true, frontendPermission: 'ATTENDANCE_COMPENSATION' } },
        { path: 'employee-attendance/payroll', name: 'employeeAttendancePayroll', component: () => import('@/views/dashboard/employee-attendance/EmployeePayrollPage.vue'), meta: { title: '工资统计', requiresAuth: true, frontendPermission: 'ATTENDANCE_PAYROLL' } },
        { path: 'finance', redirect: () => firstAllowedPath(useAuthStore().user, '/finance') },
        { path: 'finance/expenses', name: 'financeExpenses', component: () => import('@/views/dashboard/FinancePage.vue'), meta: { title: '支出账单', requiresAuth: true, frontendPermission: 'FINANCE_EXPENSES' } },
        { path: 'finance/income', name: 'financeIncome', component: () => import('@/views/dashboard/FinanceIncomePage.vue'), meta: { title: '收入账单', requiresAuth: true, frontendPermission: 'FINANCE_INCOME' } },
        {
          path: 'finance/customer-sample-stats',
          name: 'financeCustomerSampleStats',
          component: () => import('@/views/dashboard/FinanceCustomerSampleStatsPage.vue'),
          meta: { title: '客户样品统计', requiresAuth: true, frontendPermission: 'FINANCE_CUSTOMER_SAMPLE_STATS' }
        },
        { path: 'finance/unsettled', name: 'financeUnsettled', component: () => import('@/views/dashboard/FinanceUnsettledPage.vue'), meta: { title: '未结款', requiresAuth: true, frontendPermission: 'FINANCE_UNSETTLED' } },
        {
          path: 'finance/monthly-settlement',
          name: 'financeMonthlySettlement',
          component: () => import('@/views/dashboard/FinanceMonthlySettlementPage.vue'),
          meta: { title: '月结款', requiresAuth: true, frontendPermission: 'FINANCE_MONTHLY_SETTLEMENT' }
        },
        { path: 'prepaid', redirect: () => prepaidRootRedirect(useAuthStore().user) },
        {
          path: 'prepaid/recharges',
          name: 'prepaidRecharges',
          component: () => import('@/views/dashboard/PrepaidRechargePage.vue'),
          meta: { title: '预存款充值', requiresAuth: true, frontendPermission: 'PREPAID_RECHARGE' }
        },
        {
          path: 'prepaid/customers',
          name: 'prepaidCustomers',
          component: () => import('@/views/dashboard/PrepaidCustomersPage.vue'),
          meta: { title: '预存款客户', requiresAuth: true, frontendPermission: 'PREPAID_CUSTOMERS' }
        },
        {
          path: 'prepaid/consumptions',
          name: 'prepaidConsumptions',
          component: () => import('@/views/dashboard/PrepaidConsumptionsPage.vue'),
          meta: { title: '消费明细', requiresAuth: true, frontendPermission: 'PREPAID_CONSUMPTIONS' }
        },
        {
          path: 'prepaid/settlements',
          name: 'prepaidSettlements',
          component: () => import('@/views/dashboard/PrepaidSettlementsPage.vue'),
          meta: { title: '转账结算', requiresAuth: true, frontendPermission: 'PREPAID_SETTLEMENTS' }
        },
        { path: 'reports', name: 'reports', component: () => import('@/views/dashboard/ReportPage.vue'), meta: { title: '报表', requiresAuth: true, frontendPermission: 'REPORTS' } },
        { path: 'medicine-inventory', redirect: () => firstAllowedPath(useAuthStore().user, '/medicine-inventory') },
        {
          path: 'medicine-inventory/stock',
          name: 'medicineInventoryStock',
          component: () => import('@/views/dashboard/MedicineInventoryStockPage.vue'),
          meta: { title: '药品库存', requiresAuth: true, frontendPermission: 'MEDICINE_STOCK' }
        },
        {
          path: 'medicine-inventory/inbound',
          name: 'medicineInventoryInbound',
          component: () => import('@/views/dashboard/MedicineInventoryInboundPage.vue'),
          meta: { title: '药品入库', requiresAuth: true, frontendPermission: 'MEDICINE_INBOUND' }
        },
        {
          path: 'medicine-inventory/outbound',
          name: 'medicineInventoryOutbound',
          component: () => import('@/views/dashboard/MedicineInventoryOutboundPage.vue'),
          meta: { title: '药品出库', requiresAuth: true, frontendPermission: 'MEDICINE_OUTBOUND' }
        },
        {
          path: 'customers-overview',
          name: 'customerOverview',
          component: () => import('@/views/dashboard/CustomerOverviewPage.vue'),
          meta: { title: '客户总览', requiresAuth: true, frontendPermission: 'CUSTOMER_OVERVIEW' }
        },
        { path: 'blacklist', name: 'blacklist', component: () => import('@/views/dashboard/BlacklistPage.vue'), meta: { title: '黑名单', requiresAuth: true, frontendPermission: 'BLACKLIST' } },
        { path: 'no-menu-permission', name: 'noMenuPermission', component: () => import('@/views/dashboard/NoMenuPermissionPage.vue'), meta: { title: '暂无菜单权限', requiresAuth: true } }
      ]
    },
    { path: '/:pathMatch(.*)*', redirect: () => firstAllowedPath(useAuthStore().user) }
  ]
})

router.beforeEach(async (to) => {
  const authStore = useAuthStore()
  if (to.path === '/ai/feishu/bind' || to.path === '/ai/feishu/access') {
    if (!authStore.isLoggedIn) { rememberFeishuReturn('frontend', to.fullPath); return '/login' }
    return true
  }
  if (to.path === '/login' && authStore.isLoggedIn) return feishuLoginReturn('frontend', true)
  const redirect = resolveAuthRedirect({
    isLoggedIn: authStore.isLoggedIn,
    toPath: to.path,
    requiresAuth: to.matched.some((record) => record.meta.requiresAuth),
    authenticatedHome: firstAllowedPath(authStore.user)
  })
  if (redirect) return redirect

  if (authStore.user && !canAccessPath(authStore.user, to.path)) {
    return firstAllowedPath(authStore.user)
  }

  const accessGuard = useAccessGuardStore()
  const followsAccessPassword = authStore.user?.requiresAccessGuardPassword !== false
  if (followsAccessPassword && accessGuard.isProtectedPath(to.path)) await accessGuard.loadGroups()
  if (followsAccessPassword && accessGuard.requiresAccessForPath(to.path)) {
    const feature = featureForPath(to.path)
    if (!feature) return true
    accessGuard.requestFeatureAccess(feature, {
      title: getAccessGuardTitle(to.path),
      message: '请输入访问密码后进入该功能，验证通过后在设置的时间内可免输密码切换。',
      onSuccess: () => {
        void router.push(to.fullPath)
      }
    })
    return false
  }

  return true
})

function getAccessGuardTitle(path: string) {
  if (path.startsWith('/employee-attendance')) return '员工考勤访问验证'
  if (path.startsWith('/finance')) return '财务访问验证'
  if (path.startsWith('/medicine-inventory')) return '药品库存访问验证'
  if (path.startsWith('/reports')) return '报表访问验证'
  if (path.startsWith('/customers-overview')) return '客户总览访问验证'
  if (path.startsWith('/blacklist')) return '黑名单访问验证'
  return '访问验证'
}

export default router
