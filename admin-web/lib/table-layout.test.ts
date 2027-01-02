import { describe, it, expect } from 'vitest'
import {
  LAYOUT_COLS,
  layoutTables,
  moveTable,
  type LayoutTable,
} from './table-layout'

const ban = (
  id: string,
  table_number: string,
  pos_x: number | null = null,
  pos_y: number | null = null,
): LayoutTable => ({ id, table_number, pos_x, pos_y })

describe('layoutTables', () => {
  it('danh sách rỗng → không có ô nào', () => {
    expect(layoutTables([])).toEqual([])
  })

  it('bàn chưa sắp được xếp trái sang phải theo tên, số hiểu theo kiểu số', () => {
    const out = layoutTables([ban('c', 'Bàn 10'), ban('a', 'Bàn 2'), ban('b', 'Bàn 1')])
    expect(out.map((t) => t.table_number)).toEqual(['Bàn 1', 'Bàn 2', 'Bàn 10'])
    expect(out.map((t) => [t.x, t.y])).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
    ])
  })

  it('xếp quá số cột thì xuống hàng mới', () => {
    const nhieu = Array.from({ length: LAYOUT_COLS + 2 }, (_, i) => ban(`t${i}`, `Bàn ${i + 1}`))
    const out = layoutTables(nhieu)
    expect(out[LAYOUT_COLS]).toMatchObject({ x: 0, y: 1 })
    expect(out[LAYOUT_COLS + 1]).toMatchObject({ x: 1, y: 1 })
  })

  it('bàn đã có toạ độ thì giữ nguyên, không bị xếp lại', () => {
    const out = layoutTables([ban('a', 'Bàn 1', 5, 3)])
    expect(out[0]).toMatchObject({ x: 5, y: 3 })
  })

  it('bàn chưa sắp không được đè lên ô mà bàn đã sắp đang chiếm', () => {
    const out = layoutTables([ban('a', 'Bàn 1', 0, 0), ban('b', 'Bàn 2')])
    const b = out.find((t) => t.id === 'b')!
    expect([b.x, b.y]).toEqual([1, 0])
  })

  // Dữ liệu hỏng: bàn xét sau bị coi như CHƯA SẮP, theo cùng một luật với bàn mới (nối tiếp dãy của nó).
  it('hai bàn cùng toạ độ (dữ liệu hỏng) thì bàn sau nối tiếp cạnh bàn trước', () => {
    const out = layoutTables([ban('a', 'Bàn 1', 2, 0), ban('b', 'Bàn 2', 2, 0)])
    expect(out.find((t) => t.id === 'a')).toMatchObject({ x: 2, y: 0 })
    expect(out.find((t) => t.id === 'b')).toMatchObject({ x: 3, y: 0 })
  })

  it('toạ độ ngoài lưới bị coi như chưa sắp', () => {
    const out = layoutTables([ban('a', 'Bàn 1', LAYOUT_COLS + 4, 0)])
    expect(out[0]).toMatchObject({ x: 0, y: 0 })
  })
})

describe('bàn mới nối tiếp dãy của nó', () => {
  const o = (name: string, area_id: string, x: number | null = null, y: number | null = null): LayoutTable => ({ ...ban(name, name, x, y), area_id })
  const cho = (tables: LayoutTable[], name: string, opts?: Parameters<typeof layoutTables>[1]) => {
    const t = layoutTables(tables, opts).find((p) => p.id === name)!
    return [t.x, t.y]
  }

  it('dãy ngang: đứng bên phải bàn số liền trước, không nhảy lên ô trống ở khu khác', () => {
    const tables = [o('H11', 'h', 0, 0), o('H12', 'h', 1, 0), o('S31', 's', 0, 1), o('S32', 's', 1, 1), o('S33', 's', 2, 1), o('S34', 's')]
    expect(cho(tables, 'S34')).toEqual([3, 1])
  })
  it('dãy dọc: đứng ngay dưới bàn số liền trước', () => {
    const tables = [o('S11', 's', 3, 0), o('S12', 's', 3, 1), o('S21', 's', 4, 0), o('S22', 's', 4, 1), o('S13', 's')]
    expect(cho(tables, 'S13')).toEqual([3, 2])
  })
  it('thêm liền nhiều bàn: nối nhau đúng thứ tự', () => {
    const tables = [o('S31', 's', 5, 0), o('S32', 's', 5, 1), o('S34', 's'), o('S33', 's')]
    expect([cho(tables, 'S33'), cho(tables, 'S34')]).toEqual([[5, 2], [5, 3]])
  })
  it('đi tiếp qua bàn cùng khu, dừng ở bàn khu khác rồi tìm ô gần khu nhất', () => {
    expect(cho([o('S1', 's', 0, 0), o('S2', 's', 1, 0), o('S9', 's', 2, 0), o('S3', 's')], 'S3')).toEqual([3, 0])
    expect(cho([o('S1', 's', 0, 0), o('S2', 's', 1, 0), o('H1', 'h', 2, 0), o('S3', 's')], 'S3')).toEqual([0, 1])
  })
  it('cuối hàng 12 cột: xuống hàng dưới', () => {
    expect(cho([o('S11', 's', LAYOUT_COLS - 2, 0), o('S12', 's', LAYOUT_COLS - 1, 0), o('S13', 's')], 'S13')).toEqual([LAYOUT_COLS - 2, 1])
  })
  it('tên không có số hoặc không có bàn liền trước: gần khu của nó', () => {
    const tables = [o('H1', 'h', 0, 0), o('S5', 's', 4, 2), o('S6', 's', 5, 2)]
    expect(cho([...tables, o('VIP', 's')], 'VIP')).toEqual([6, 2])
    expect(cho([...tables, o('S1', 's')], 'S1')).toEqual([6, 2])
  })
  it('khu chưa có bàn nào: hàng mới dưới cùng khi chung mặt sàn, ô đầu tiên khi mỗi khu một lưới', () => {
    const tables = [o('H1', 'h', 3, 2), o('V1', 'v'), o('V2', 'v')]
    expect([cho(tables, 'V1', { newAreaBelow: true }), cho(tables, 'V2', { newAreaBelow: true })]).toEqual([[0, 3], [1, 3]])
    expect(cho(tables, 'V1')).toEqual([0, 0])
  })
  it('hết hàng cho phép thì về ô trống đầu tiên, không mất bàn', () => {
    const tables = [o('S1', 's', 3, 0), o('S2', 's', 3, 1), o('S3', 's'), o('V1', 'v')]
    expect(cho(tables, 'S3', { rows: 2, newAreaBelow: true })).toEqual([4, 0])
    expect(cho(tables, 'V1', { rows: 2, newAreaBelow: true })).toEqual([0, 0])
  })
  it('bàn đã có chỗ không bao giờ bị dời', () => {
    const out = layoutTables([o('S1', 's', 7, 4), o('S2', 's', 1, 9), o('S3', 's'), o('H1', 'h', 0, 0)])
    expect(out.filter((t) => t.id !== 'S3').map((t) => [t.id, t.x, t.y])).toEqual([['H1', 0, 0], ['S1', 7, 4], ['S2', 1, 9]])
  })
})

describe('moveTable', () => {
  const base = () => layoutTables([ban('a', 'Bàn 1'), ban('b', 'Bàn 2')])

  it('chuyển sang ô trống', () => {
    const out = moveTable(base(), 'a', 4, 2)
    expect(out.find((t) => t.id === 'a')).toMatchObject({ x: 4, y: 2 })
    expect(out.find((t) => t.id === 'b')).toMatchObject({ x: 1, y: 0 })
  })

  it('thả vào ô đã có bàn khác → ĐỔI CHỖ hai bàn, không chồng', () => {
    const out = moveTable(base(), 'a', 1, 0)
    expect(out.find((t) => t.id === 'a')).toMatchObject({ x: 1, y: 0 })
    expect(out.find((t) => t.id === 'b')).toMatchObject({ x: 0, y: 0 })
  })

  it('thả vào đúng ô cũ → không đổi gì', () => {
    const out = moveTable(base(), 'a', 0, 0)
    expect(out).toEqual(base())
  })

  it('id không có thật → trả nguyên danh sách', () => {
    expect(moveTable(base(), 'khong-co', 3, 3)).toEqual(base())
  })

  it('toạ độ ngoài lưới → từ chối, trả nguyên danh sách', () => {
    expect(moveTable(base(), 'a', LAYOUT_COLS, 0)).toEqual(base())
    expect(moveTable(base(), 'a', -1, 0)).toEqual(base())
  })
})
