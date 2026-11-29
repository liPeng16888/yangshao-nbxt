import { describe, expect, it } from 'vitest'
import { defaultLabParameters } from '@/constants/labSheetTemplate'
import { sampleRetestInputFields, type SampleRetest } from '@/types/labSheet'
import { hasRetestInput, retestGridColumns } from './sampleRetest'

const redactedRetestContract = {
  id: 'retest-redacted',
  sampleBlockId: 'block-1',
  sequence: 1,
  status: 'ACTIVE',
  everFilled: true,
  readonly: false,
  sensitiveFieldsHidden: true,
  inputs: { ironRaw: null },
  results: {
    iron: null, silicon: null, aluminum: null, aluminumSiliconRatio: null, total: null,
    density: null, calcium: null, magnesium: null, titanium: null, bottleDensity: null,
    moisture: null, burnLoss: null
  },
  parameterSnapshot: defaultLabParameters,
  voidReason: null,
  createdById: 'user-1',
  updatedById: 'user-1',
  voidedById: null,
  createdAt: '2026-08-20T00:00:00.000Z',
  updatedAt: '2026-08-20T00:00:00.000Z',
  voidedAt: null
} satisfies SampleRetest

describe('sample retest shared grid mapping', () => {
  it('models the always-present nullable protected wire response', () => {
    expect(redactedRetestContract.results.iron).toBeNull()
    expect(redactedRetestContract).toHaveProperty('sensitiveFieldsHidden', true)
    expect(redactedRetestContract).toHaveProperty('voidReason', null)
    expect(redactedRetestContract).toHaveProperty('voidedById', null)
    expect(redactedRetestContract).toHaveProperty('voidedAt', null)
  })

  it('treats zero as entered data and never exposes difference columns', () => {
    expect(hasRetestInput({ ironRaw: 0 })).toBe(true)
    expect(hasRetestInput({ ironRaw: Number.NaN })).toBe(false)
    expect(hasRetestInput({ ironRaw: Number.POSITIVE_INFINITY })).toBe(false)
    expect(retestGridColumns.some((column) => /差值|偏差|合格/.test(column.label))).toBe(false)
  })

  it('maps every supported input to the C through W calculation columns', () => {
    expect(retestGridColumns).toHaveLength(21)
    expect(retestGridColumns.map((column) => column.key)).toEqual([
      'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P',
      'Q', 'R', 'S', 'T', 'U', 'V', 'W'
    ])
    expect(retestGridColumns.find((column) => column.key === 'C')).toMatchObject({
      inputField: 'ironRaw', resultField: 'iron'
    })
    expect(retestGridColumns.find((column) => column.key === 'Q')).toMatchObject({
      inputField: 'waterSample', resultField: 'bottleDensity'
    })
    expect(retestGridColumns.find((column) => column.key === 'U')).toMatchObject({
      inputField: 'crucible', resultField: 'burnLoss'
    })

    const gridInputFields = retestGridColumns.flatMap((column) => column.inputField ? [column.inputField] : [])
    expect(gridInputFields.sort()).toEqual([...sampleRetestInputFields].sort())
  })
})
