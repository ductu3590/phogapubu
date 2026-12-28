// Đồ nghề cho bài thử xếp bàn trên mặt sàn chung (yg-xep-ban.spec.ts): chụp / trả lại sơ đồ của quán và thao tác trên lưới.
// Lưu sơ đồ ghi lại chỗ của MỌI bàn trong quán, kể cả bàn thật, nên phải trả lại đúng từng giá trị.
import fs from 'node:fs'
import path from 'node:path'
import type { Page } from '@playwright/test'
import type { SupabaseClient } from '@supabase/supabase-js'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>

export type Line = { dir: 'v' | 'h'; at: number; from: number; to: number }
type AreaRow = { id: string; name: string; sort_order: number; color: string | null }
type TableRow = { id: string; is_active: boolean; area_id: string | null; pos_x: number | null; pos_y: number | null }
export type Floor = { version: number; mode: string; lines: Line[]; areas: AreaRow[]; tables: TableRow[] }

// ---------- Chụp và trả lại ----------

/** Đọc sơ đồ của quán. Máy chủ chưa có mig 163 thì ném ngay ở đây, trước khi bài thử đụng gì. */
export async function readFloor(admin: Db, storeId: string): Promise<Floor> {
  const [store, areas, tables] = await Promise.all([
    admin.from('stores').select('table_layout_version, table_layout_mode, table_layout_lines').eq('id', storeId).single(),
    admin.from('table_areas').select('id, name, sort_order, color').eq('store_id', storeId).order('id'),
    admin.from('tables').select('id, is_active, area_id, pos_x, pos_y').eq('store_id', storeId).order('id'),
  ])
  const error = store.error ?? areas.error ?? tables.error
  if (error) throw new Error(`Không đọc được sơ đồ của quán: ${error.message}`)
  return {
    version: store.data!.table_layout_version, mode: store.data!.table_layout_mode, lines: store.data!.table_layout_lines,
    areas: areas.data as AreaRow[], tables: tables.data as TableRow[],
  }
}

export function writeSnapshot(file: string, storeId: string, floor: Floor) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  // flag wx: không bao giờ đè lên bản chụp của lượt trước chưa trả lại.
  fs.writeFileSync(file, JSON.stringify({ storeId, takenAt: new Date().toISOString(), floor }, null, 2), { flag: 'wx' })
}

export function readSnapshot(file: string, storeId: string): Floor {
  const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as { storeId: string; floor: Floor }
  if (saved.storeId !== storeId) throw new Error(`${file} là bản chụp của quán khác — không trả lại.`)
  return saved.floor
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const place = (t: TableRow) => [t.area_id, t.pos_x, t.pos_y]
const area = (a: AreaRow) => [a.name, a.sort_order, a.color]

/** Dòng của bản chụp mà hiện tại đang khác. Dòng đã bị xoá (bàn E2E sau khi dọn) thì bỏ qua. */
function changedRows<T extends { id: string }>(want: T[], now: T[], pick: (row: T) => unknown[]): T[] {
  const byId = new Map(now.map((row) => [row.id, row]))
  return want.filter((row) => byId.has(row.id) && !same(pick(row), pick(byId.get(row.id)!)))
}

const differs = (want: Floor, now: Floor) =>
  !same([want.mode, want.lines], [now.mode, now.lines]) || changedRows(want.areas, now.areas, area).length > 0 || changedRows(want.tables, now.tables, place).length > 0

/**
 * Trả sơ đồ về đúng bản chụp rồi đọc lại đối chiếu; thử tối đa 3 lần, không được thì ném.
 * KHÔNG ghi table_layout_version: trigger tự tăng nó, bản nháp đang mở ở máy khác vì thế hết hiệu lực đúng như thật.
 */
export async function restoreFloor(admin: Db, storeId: string, want: Floor): Promise<void> {
  const check = ({ error }: { error: { message: string } | null }) => { if (error) throw new Error(error.message) }
  let last = ''
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const now = await readFloor(admin, storeId)
      for (const { id, name, sort_order, color } of changedRows(want.areas, now.areas, area)) {
        check(await admin.from('table_areas').update({ name, sort_order, color }).eq('store_id', storeId).eq('id', id))
      }
      const moved = changedRows(want.tables, now.tables, place)
      if (moved.length > 0) {
        // Hai bàn không được chung (khu, cột, hàng). Trả từng bàn một thì bàn sau có thể còn đứng ở ô bàn trước cần:
        // nhấc hết các bàn lệch ra khỏi lưới rồi mới đặt.
        check(await admin.from('tables').update({ pos_x: null, pos_y: null }).eq('store_id', storeId).in('id', moved.map((t) => t.id)))
        for (const { id, area_id, pos_x, pos_y } of moved) {
          check(await admin.from('tables').update({ area_id, pos_x, pos_y }).eq('store_id', storeId).eq('id', id))
        }
      }
      if (!same([want.mode, want.lines], [now.mode, now.lines])) {
        check(await admin.from('stores').update({ table_layout_mode: want.mode, table_layout_lines: want.lines }).eq('id', storeId))
      }
      if (!differs(want, await readFloor(admin, storeId))) return
      last = 'đọc lại vẫn lệch bản chụp'
    } catch (e) {
      last = e instanceof Error ? e.message : String(e)
    }
  }
  throw new Error(`Chưa trả được sơ đồ của quán về như cũ: ${last}`)
}

// ---------- Lưới trên màn hình ----------

type Kind = 'sales' | 'arrange'
/** Bàn nào đang ở ô nào: { idBàn: "cột,hàng" }, đếm từ 0. */
export type Places = Record<string, string>

const cellAt = (page: Page, x: number, y: number) => page.locator(`[data-floor-canvas="arrange"] [data-floor-cell="${x},${y}"]`)

export async function readPlaces(page: Page, kind: Kind): Promise<Places> {
  return Object.fromEntries(await page.locator(`[data-floor-canvas="${kind}"] [data-floor-cell]`).evaluateAll((cells) => cells.flatMap((cell) => {
    const id = cell.querySelector('button[data-table-id]')?.getAttribute('data-table-id')
    return id ? [[id, cell.getAttribute('data-floor-cell')!]] : []
  })))
}

/** Vạch đang vẽ, dạng "v:2:0-1", xếp theo chữ. */
export async function readLines(page: Page, kind: Kind): Promise<string[]> {
  return (await page.locator(`[data-floor-canvas="${kind}"] [data-line]`).evaluateAll((els) => els.map((el) => el.getAttribute('data-line')!))).sort()
}

export const lineKey = (l: Line) => `${l.dir}:${l.at}:${l.from}-${l.to}`

const xy = (cell: string) => cell.split(',').map(Number) as [number, number]
const nearest = (from: string, cells: string[]) => {
  const [x, y] = xy(from)
  const far = (cell: string) => Math.abs(xy(cell)[0] - x) + Math.abs(xy(cell)[1] - y)
  return cells.reduce((a, b) => (far(b) < far(a) ? b : a))
}

/** Ô trống gần bàn nhất (kéo quãng ngắn, không phải cuộn giữa chừng). */
export async function nearestEmptyCell(page: Page, tableId: string): Promise<string> {
  const places = await readPlaces(page, 'arrange')
  const taken = new Set(Object.values(places))
  const cells = await page.locator('[data-floor-canvas="arrange"] [data-floor-cell]').evaluateAll((els) => els.map((el) => el.getAttribute('data-floor-cell')!))
  return nearest(places[tableId], cells.filter((cell) => !taken.has(cell)))
}

/** Bàn gần nhất trong danh sách cho phép. */
export function nearestTable(places: Places, tableId: string, among: string[]): string {
  const cell = nearest(places[tableId], among.filter((id) => id !== tableId).map((id) => places[id]))
  return among.find((id) => places[id] === cell)!
}

async function centre(page: Page, cell: string) {
  const [x, y] = xy(cell)
  await cellAt(page, x, y).evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }))
}

async function rect(page: Page, x: number, y: number) {
  const box = await cellAt(page, x, y).boundingBox()
  if (!box) throw new Error(`Không thấy ô ${x},${y} trên màn Xếp bàn`)
  return { left: box.x, right: box.x + box.width, top: box.y, bottom: box.y + box.height }
}

async function mouseDrag(page: Page, from: [number, number], to: [number, number]) {
  await page.mouse.move(...from)
  await page.mouse.down()
  await page.mouse.move(...to, { steps: 8 })
  await page.mouse.up()
}

export async function dragTable(page: Page, fromCell: string, toCell: string) {
  await centre(page, fromCell)
  const [a, b] = [await rect(page, ...xy(fromCell)), await rect(page, ...xy(toCell))]
  await mouseDrag(page, [(a.left + a.right) / 2, (a.top + a.bottom) / 2], [(b.left + b.right) / 2, (b.top + b.bottom) / 2])
}

/** Kéo dọc theo khe, từ đầu ô đầu tới cuối ô cuối. */
export async function drawLine(page: Page, { dir, at, from, to }: Line) {
  await centre(page, dir === 'v' ? `${at},${from}` : `${from},${at}`)
  if (dir === 'v') {
    const x = ((await rect(page, at - 1, from)).right + (await rect(page, at, from)).left) / 2
    await mouseDrag(page, [x, (await rect(page, at, from)).top + 6], [x, (await rect(page, at, to)).bottom - 6])
  } else {
    const y = ((await rect(page, from, at - 1)).bottom + (await rect(page, from, at)).top) / 2
    await mouseDrag(page, [(await rect(page, from, at)).left + 6, y], [(await rect(page, to, at)).right - 6, y])
  }
}
