// Sơ đồ bàn của màn POS (/admin/pos, tab Sơ đồ bàn) — logic xếp lưới tách hẳn khỏi React để test được.
//
// Toạ độ là Ô LƯỚI, không phải pixel (spec 2026-09-03 §1.2): snap lưới thì không bao giờ có
// hai bàn chồng nhau, và sơ đồ không vỡ khi cửa sổ đổi cỡ.

export const LAYOUT_COLS = 12

export type LayoutTable = {
  id: string
  table_number: string
  pos_x: number | null
  pos_y: number | null
  /** Khu của bàn: bàn chưa có chỗ đứng gần bàn cùng khu. Thiếu = mọi bàn cùng một khu. */
  area_id?: string | null
}

/** Bàn đã có chỗ đứng chắc chắn trên lưới. */
export type PlacedTable = LayoutTable & { x: number; y: number }

/** Thứ tự theo tên bàn kiểu số: "Bàn 2" trước "Bàn 10". */
export const byTableName = (a: { table_number: string }, b: { table_number: string }) =>
  a.table_number.localeCompare(b.table_number, 'vi', { numeric: true, sensitivity: 'base' })

const key = (x: number, y: number) => `${x},${y}`

function inGrid(x: number | null, y: number | null): boolean {
  return (
    x !== null &&
    y !== null &&
    Number.isInteger(x) &&
    Number.isInteger(y) &&
    x >= 0 &&
    x < LAYOUT_COLS &&
    y >= 0
  )
}

// Ô trống đầu tiên tính từ (0,0) sang phải rồi xuống hàng.
function firstFree(taken: { has(k: string): boolean }): { x: number; y: number } {
  for (let y = 0; ; y++) {
    for (let x = 0; x < LAYOUT_COLS; x++) {
      if (!taken.has(key(x, y))) return { x, y }
    }
  }
}

export type LayoutOptions = {
  /** Số hàng tối đa của lưới; không truyền = không giới hạn. */
  rows?: number
  /** Khu chưa có bàn nào đứng yên: bắt đầu ở hàng mới dưới cùng (mặt sàn chung), thay vì ô trống đầu tiên. */
  newAreaBelow?: boolean
}

/** "S34" → { prefix: "s", no: 34 }; tên không kết thúc bằng số → null. */
function nameParts(name: string): { prefix: string; no: number } | null {
  const m = /^(.*?)(\d+)$/.exec(name.trim())
  return m ? { prefix: m[1].trim().toLowerCase(), no: Number(m[2]) } : null
}

const sameArea = (a: LayoutTable, b: LayoutTable) => (a.area_id ?? null) === (b.area_id ?? null)

/** Dãy bàn đi ngang hay đi xuống: so các bàn số liền nhau đứng cạnh nhau. Không đoán được → null. */
function runsDown(tables: PlacedTable[], prefix: string | null): boolean | null {
  const at = new Map<string, PlacedTable>()
  for (const t of tables) {
    const n = nameParts(t.table_number)
    if (n && (prefix === null || n.prefix === prefix)) at.set(`${n.prefix}|${n.no}`, t)
  }
  let down = 0
  let across = 0
  for (const [k, t] of at) {
    const cut = k.lastIndexOf('|')
    const next = at.get(`${k.slice(0, cut)}|${Number(k.slice(cut + 1)) + 1}`)
    if (!next) continue
    if (next.x === t.x && next.y === t.y + 1) down++
    else if (next.y === t.y && next.x === t.x + 1) across++
  }
  return down === across ? null : down > across
}

/** Ô cho một bàn chưa có chỗ: nối tiếp dãy của nó, không được thì ô trống gần khu của nó nhất. */
function placeNew(t: LayoutTable, placed: PlacedTable[], taken: Map<string, PlacedTable>, opts: LayoutOptions): { x: number; y: number } {
  const rows = opts.rows ?? Infinity
  const mine = placed.filter((p) => sameArea(p, t))
  const lastRow = placed.reduce((max, p) => Math.max(max, p.y), -1)
  if (mine.length === 0) {
    return opts.newAreaBelow && lastRow + 1 < rows ? { x: 0, y: lastRow + 1 } : firstFree(taken)
  }

  const name = nameParts(t.table_number)
  const down = (name && runsDown(mine, name.prefix)) ?? runsDown(mine, null) ?? false

  // 1. Từ bàn số liền trước, đi theo chiều của dãy; qua được bàn cùng khu, gặp khu khác thì dừng.
  let before: { table: PlacedTable; no: number } | null = null
  for (const p of mine) {
    const n = nameParts(p.table_number)
    if (name && n && n.prefix === name.prefix && n.no < name.no && (!before || n.no > before.no)) before = { table: p, no: n.no }
  }
  if (before) {
    let { x, y } = before.table
    for (;;) {
      if (down) y++
      else x++
      if (x >= LAYOUT_COLS || y >= rows) break
      const other = taken.get(key(x, y))
      if (!other) return { x, y }
      if (!sameArea(other, t)) break
    }
  }

  // 2. Ô trống gần khu nhất; bằng nhau thì nối theo chiều dãy, rồi chiều kia, rồi trên và trái trước.
  const isMine = (x: number, y: number) => {
    const p = taken.get(key(x, y))
    return p !== undefined && sameArea(p, t)
  }
  let best: { x: number; y: number; score: number[] } | null = null
  for (let y = 0; y <= Math.min(lastRow + 1, rows - 1); y++) {
    for (let x = 0; x < LAYOUT_COLS; x++) {
      if (taken.has(key(x, y))) continue
      const distance = Math.min(...mine.map((p) => Math.abs(p.x - x) + Math.abs(p.y - y)))
      const below = isMine(x, y - 1)
      const right = isMine(x - 1, y)
      const rank = (down ? below : right) ? 0 : below || right ? 1 : 2
      if (!best || distance < best.score[0] || (distance === best.score[0] && rank < best.score[1])) best = { x, y, score: [distance, rank] }
    }
  }
  return best ? { x: best.x, y: best.y } : firstFree(taken)
}

/**
 * Xếp danh sách bàn vào lưới.
 *
 * Bàn đã có toạ độ hợp lệ giữ nguyên chỗ. Bàn chưa sắp (hoặc toạ độ hỏng / ngoài lưới) nối tiếp dãy của nó trong khu
 * (S34 cạnh S33 nếu dãy đi ngang, dưới S33 nếu dãy đi xuống), duyệt theo tên bàn kiểu số ("Bàn 2" trước "Bàn 10").
 * Hai bàn tranh nhau một ô (dữ liệu hỏng) thì bàn xét sau bị coi như chưa sắp — thà lệch một ô còn hơn vẽ đè mất một bàn.
 */
export function layoutTables<T extends LayoutTable>(tables: T[], opts: LayoutOptions = {}): (T & { x: number; y: number })[] {
  const theoTen = [...tables].sort(byTableName)

  const taken = new Map<string, PlacedTable>()
  const out: (T & { x: number; y: number })[] = []
  const put = (t: T, x: number, y: number) => {
    const placed = { ...t, x, y }
    taken.set(key(x, y), placed)
    out.push(placed)
  }

  // Vòng 1: bàn đã sắp — giữ chỗ trước để bàn chưa sắp không cướp mất.
  const waiting: T[] = []
  for (const t of theoTen) {
    if (inGrid(t.pos_x, t.pos_y) && !taken.has(key(t.pos_x!, t.pos_y!))) put(t, t.pos_x!, t.pos_y!)
    else waiting.push(t)
  }

  // Vòng 2: mọi bàn còn lại.
  for (const t of waiting) {
    const { x, y } = placeNew(t, out, taken, opts)
    put(t, x, y)
  }

  return out.sort((a, b) => a.y - b.y || a.x - b.x)
}

/**
 * Kéo một bàn sang ô (x, y). Ô đang có bàn khác thì ĐỔI CHỖ hai bàn — không cho chồng, và
 * cũng không "đẩy dây chuyền" (khó đoán khi kéo nhanh giữa ca).
 * Toạ độ ngoài lưới hoặc id không tồn tại: trả nguyên danh sách, coi như thao tác không xảy ra.
 */
export function moveTable<T extends PlacedTable>(
  placed: T[],
  tableId: string,
  x: number,
  y: number,
): T[] {
  if (!inGrid(x, y)) return placed
  const keo = placed.find((t) => t.id === tableId)
  if (!keo) return placed
  if (keo.x === x && keo.y === y) return placed

  const cho = placed.find((t) => t.x === x && t.y === y)
  const next = placed.map((t) => {
    if (t.id === keo.id) return { ...t, x, y }
    if (cho && t.id === cho.id) return { ...t, x: keo.x, y: keo.y }
    return t
  })
  return next.sort((a, b) => a.y - b.y || a.x - b.x)
}

/** Những bàn có toạ độ khác trước → đúng phần cần ghi xuống DB, không ghi thừa. */
