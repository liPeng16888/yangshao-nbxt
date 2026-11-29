import type {
  LabFormulaResult,
  SampleRetestInput,
  SampleRetestInputField
} from '@/types/labSheet'
import { sampleRetestInputFields } from '@/types/labSheet'

export interface RetestGridColumn {
  key: string
  label: string
  inputField?: SampleRetestInputField
  resultField?: keyof LabFormulaResult
}

export const retestGridColumns: RetestGridColumn[] = [
  { key: 'C', label: '铁', inputField: 'ironRaw', resultField: 'iron' },
  { key: 'D', label: '硅', inputField: 'siliconRaw', resultField: 'silicon' },
  { key: 'E', label: '调整数', inputField: 'siliconAdjust' },
  { key: 'F', label: '铝', inputField: 'aluminumRaw', resultField: 'aluminum' },
  { key: 'G', label: '调整数', inputField: 'aluminumAdjust' },
  { key: 'H', label: '铝硅比', resultField: 'aluminumSiliconRatio' },
  { key: 'I', label: '合量', resultField: 'total' },
  { key: 'J', label: '硫', inputField: 'sulfur' },
  { key: 'K', label: '比重', inputField: 'densityRaw', resultField: 'density' },
  { key: 'L', label: '白度', inputField: 'whiteness' },
  { key: 'M', label: '钙', inputField: 'calciumRaw', resultField: 'calcium' },
  { key: 'N', label: '镁', inputField: 'magnesiumRaw', resultField: 'magnesium' },
  { key: 'O', label: '碳', inputField: 'carbon' },
  { key: 'P', label: '钛', inputField: 'titaniumRaw', resultField: 'titanium' },
  { key: 'Q', label: '样', inputField: 'waterSample', resultField: 'bottleDensity' },
  { key: 'R', label: '瓶+水', inputField: 'bottleWater' },
  { key: 'S', label: '瓶+水+样', inputField: 'bottleWaterSample' },
  { key: 'T', label: '水份', inputField: 'moisture', resultField: 'moisture' },
  { key: 'U', label: '坩埚', inputField: 'crucible', resultField: 'burnLoss' },
  { key: 'V', label: '样重', inputField: 'sampleWeight' },
  { key: 'W', label: '烧坩埚+样', inputField: 'burnedCrucibleSample' }
]

export function hasRetestInput(inputs: SampleRetestInput) {
  return sampleRetestInputFields.some((field) => {
    const value = inputs[field]
    return typeof value === 'number' && Number.isFinite(value)
  })
}
