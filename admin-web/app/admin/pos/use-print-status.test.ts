import { describe, expect, it } from 'vitest'
import { printStatusEveryMs } from './use-print-status'

describe('nhịp hỏi trạng thái máy in', () => {
  it('có phần mềm in thì 15 giây: máy in tắt không ghi gì nên chỉ hỏi mới biết', () => {
    expect(printStatusEveryMs({ mode: 'agent', agent_online: true } as never)).toBe(15_000)
    expect(printStatusEveryMs({ mode: 'agent', agent_online: false } as never)).toBe(15_000)
  })
  it('quán in từ trình duyệt hoặc chưa đọc được gì thì 60 giây', () => {
    expect(printStatusEveryMs({ mode: 'browser' } as never)).toBe(60_000)
    expect(printStatusEveryMs(null)).toBe(60_000)
  })
})
