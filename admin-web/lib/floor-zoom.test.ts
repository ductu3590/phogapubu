import { describe, expect, it } from 'vitest'
import { clampZoom, floorZoomKey, readFloorZoom, writeFloorZoom } from './floor-zoom'

function memory(initial: Record<string, string> = {}) {
  const data = { ...initial }
  return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => { data[k] = v } }
}

describe('floor zoom', () => {
  it('giữ trong 50–150%, theo nấc 10', () => {
    expect([10, 50, 94, 100, 150, 400].map(clampZoom)).toEqual([50, 50, 90, 100, 150, 150])
    expect(clampZoom(Number('abc'))).toBe(100)
  })
  it('nhớ riêng từng quán', () => {
    const s = memory()
    writeFloorZoom(s, 'a', 70)
    expect(readFloorZoom(s, 'a')).toBe(70)
    expect(readFloorZoom(s, 'b')).toBe(100)
  })
  it('giá trị hỏng hoặc trình duyệt chặn lưu → 100%, không ném', () => {
    expect(readFloorZoom(memory({ [floorZoomKey('a')]: 'x' }), 'a')).toBe(100)
    const blocked = { getItem: () => { throw new Error('chặn') }, setItem: () => { throw new Error('chặn') } }
    expect(readFloorZoom(blocked, 'a')).toBe(100)
    expect(() => writeFloorZoom(blocked, 'a', 80)).not.toThrow()
    expect(readFloorZoom(undefined, 'a')).toBe(100)
  })
})
