import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { setupThrough117 } from './helpers/sales-report-fixture.mjs'

// Test mig 168: báo cáo bàn đã bỏ (close_reason = 'staff_reset'). Quán s1 bắt đầu ngày 05:00, s2 00:00.
// Ngày D = 2026-03-20. Mọi giờ trong dữ liệu là giờ VN (+07). Tên người lấy từ operator_display_name (mig 156 THẬT).
const pgliteModule = process.env.PGLITE_MODULE
  ? pathToFileURL(process.env.PGLITE_MODULE).href
  : '@electric-sql/pglite'
const { PGlite } = await import(pgliteModule)
const db = new PGlite()

const D = '2026-03-20'
const NEXT = '2026-03-21'
const EMPTY_DAY = '2026-02-01'
const at = (date, hms) => `${date} ${hms}+07`

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const owner = id(1), cashier = id(2), staff = id(3), owner2 = id(4), manager = id(5), waiter = id(6), mailName = id(7)
const s1 = id(10), s2 = id(11)
const tA1 = id(21), tA2 = id(22), tA3 = id(23), tS2 = id(24)
let seq = 1000
const newId = () => id(seq++)

async function as(uid, fn, role = 'authenticated') {
  await db.exec('RESET ROLE')
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [uid ?? ''])
  await db.exec(`SET ROLE ${role}`)
  try {
    return await fn()
  } finally {
    await db.exec('RESET ROLE')
  }
}
const report = (from = D, to = from, store = s1, uid = owner) => as(uid, async () =>
  (await db.query('SELECT report_abandoned_tables($1, $2::date, $3::date) AS r', [store, from, to])).rows[0].r)

async function session({ store = s1, tables = [tA1], closedAt, openedAt = at(D, '18:00:00'), reason = 'staff_reset',
  closedBy = cashier, customerName = null, booking = null, status = 'closed' }) {
  const s = newId()
  await db.query(`INSERT INTO table_sessions(id, store_id, table_id, status, opened_at, closed_at, closed_by, close_reason,
    customer_name) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
  [s, store, tables[0], status, openedAt, closedAt, closedBy, reason, customerName])
  for (const t of tables) {
    await db.query('INSERT INTO session_tables(session_id, table_id, is_open) VALUES ($1, $2, false)', [s, t])
  }
  if (booking) {
    await db.query('INSERT INTO reservations(id, store_id, session_id, customer_name) VALUES ($1, $2, $3, $4)',
      [newId(), store, s, booking])
  }
  return s
}
async function order(sessionId, { store = s1, total, status = 'cancelled', createdAt, createdBy = null, source = 'customer_zalo',
  paidAt = null, rejectedAt = null }) {
  const o = newId()
  await db.query(`INSERT INTO orders(id, store_id, session_id, status, total_amount, created_at, created_by, order_source,
    payment_received_at, rejected_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
  [o, store, sessionId, status, total, createdAt, createdBy, source, paidAt, rejectedAt])
  return o
}
async function line(orderId, { name, price, qty = 1, toppings = null, voidType = null }) {
  await db.query(`INSERT INTO order_items(id, order_id, item_name, item_price, quantity, selected_toppings, void_type)
    VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
  [newId(), orderId, name, price, qty, toppings && JSON.stringify(toppings), voidType])
}

const ids = {}

before(async () => {
  await setupThrough117(db)
  await db.exec(`
    ALTER TABLE orders ADD COLUMN created_by uuid;
    ALTER TABLE mevo_operators ADD COLUMN display_name text;
    ALTER TABLE table_sessions ADD COLUMN customer_name text;
  `)
  for (const name of ['156_order_caller_name.sql', '168_report_abandoned_tables.sql']) {
    await db.exec(await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8'))
  }
  await db.exec(`
    INSERT INTO stores(id) VALUES ('${s1}'), ('${s2}');
    INSERT INTO store_workflow_settings(store_id, business_day_start) VALUES ('${s1}', '05:00'), ('${s2}', '00:00');
    INSERT INTO mevo_operators(user_id, store_id, role, is_active, display_name) VALUES
      ('${owner}', '${s1}', 'store_owner', true, NULL), ('${cashier}', '${s1}', 'store_cashier', true, NULL),
      ('${staff}', '${s1}', 'store_staff', true, 'Phục vụ'), ('${owner2}', '${s2}', 'store_owner', true, NULL),
      ('${manager}', '${s1}', 'store_manager', true, NULL), ('${waiter}', '${s1}', 'store_staff', true, 'Lan'),
      ('${mailName}', '${s1}', 'store_cashier', true, 'thungan@quan.vn');
    INSERT INTO tables VALUES ('${tA1}', '${s1}', 'S23'), ('${tA2}', '${s1}', 'S24'), ('${tA3}', '${s1}', 'S25'),
      ('${tS2}', '${s2}', 'B1');
  `)

  // Bàn chính: ghép 2 bàn, bỏ D 19:42, tên gõ tay thắng tên đặt bàn.
  ids.main = await session({ tables: [tA1, tA2], closedAt: at(D, '19:42:00'), customerName: 'Anh Hùng', booking: 'Đặt Hùng' })
  // Lượt 1: nhân viên đặt hộ, bị huỷ do bỏ bàn.
  const o1 = await order(ids.main, { total: 195000, createdAt: at(D, '18:05:00'), createdBy: waiter, source: 'staff' })
  await line(o1, { name: 'Bia hơi', price: 15000, qty: 5 })
  await line(o1, { name: 'Gà nướng', price: 100000, toppings: [{ name: 'Sốt cay', price: 15000 }, { name: 'Rau', price: 5000 }] })
  await line(o1, { name: 'Lạc rang', price: 20000, qty: 2, voidType: 'gift' })
  await line(o1, { name: 'Món bỏ', price: 99000, qty: 3, voidType: 'cancelled' })
  // Lượt 2: khách quét QR, bếp đang làm.
  const o2 = await order(ids.main, { total: 120000, status: 'cooking', createdAt: at(D, '18:30:00') })
  await line(o2, { name: 'Lẩu thái', price: 120000 })
  // Không được hiện: lượt bị từ chối, đơn đã thu.
  const rejected = await order(ids.main, { total: 500000, createdAt: at(D, '18:40:00'), rejectedAt: at(D, '18:41:00') })
  await line(rejected, { name: 'Từ chối', price: 500000 })
  const paid = await order(ids.main, { total: 70000, status: 'paid', createdAt: at(D, '18:45:00'), paidAt: at(D, '19:00:00') })
  await line(paid, { name: 'Đã thu', price: 70000 })

  // Mọi món đã bỏ riêng trước khi bỏ bàn: vẫn hiện. Tên từ đặt bàn (tên gõ tay toàn khoảng trắng). Người bỏ có
  // display_name là email.
  ids.allVoided = await session({ tables: [tA3], closedAt: at(D, '21:00:00'), closedBy: mailName, customerName: '   ',
    booking: 'Chị Mai' })
  const o3 = await order(ids.allVoided, { total: 0, createdAt: at(D, '20:00:00'), createdBy: owner, source: 'pos' })
  await line(o3, { name: 'Khoai', price: 30000, qty: 2, voidType: 'cancelled' })

  // Bỏ lúc 01:30 đêm → vẫn là ngày D (quán bắt đầu ngày 05:00).
  ids.late = await session({ closedAt: at(NEXT, '01:30:00'), closedBy: owner })
  await line(await order(ids.late, { total: 10000, createdAt: at(D, '23:00:00') }), { name: 'Trà đá', price: 10000 })

  // Không được hiện: chưa gọi gì; có đơn rỗng; chỉ có lượt bị từ chối; đóng paid / expired; đang mở.
  await session({ closedAt: at(D, '19:00:00') })
  await order(await session({ closedAt: at(D, '19:05:00') }), { total: 0, createdAt: at(D, '18:00:00') })
  const onlyRejected = await session({ closedAt: at(D, '19:10:00') })
  await line(await order(onlyRejected, { total: 1000, createdAt: at(D, '18:00:00'), rejectedAt: at(D, '18:01:00') }),
    { name: 'x', price: 1000 })
  for (const [reason, status] of [['paid', 'closed'], ['expired', 'closed'], [null, 'open']]) {
    const s = await session({ reason, status, closedAt: status === 'open' ? null : at(D, '19:20:00') })
    await line(await order(s, { total: 40000, createdAt: at(D, '18:00:00') }), { name: 'y', price: 40000 })
  }
  // Quán khác cùng ngày.
  const other = await session({ store: s2, tables: [tS2], closedAt: at(D, '20:00:00'), closedBy: owner2 })
  await line(await order(other, { store: s2, total: 999000, createdAt: at(D, '19:00:00') }), { name: 'z', price: 999000 })
})

after(async () => db.close())

test('chỉ phiên bỏ bàn có món, trong ngày kinh doanh của giờ bỏ, mới bỏ nhất lên trước', async () => {
  const r = await report()
  assert.deepEqual(r.rows.map((x) => x.session_id), [ids.late, ids.allVoided, ids.main])
  assert.deepEqual(r.totals, { tables: 3, items_qty: 10, amount: 325000 })
  assert.equal(r.from, D)
  assert.equal(r.to, D)
  assert.equal(new Date(r.period_from).getTime(), new Date(at(D, '05:00:00')).getTime())
  assert.equal(new Date(r.period_to).getTime(), new Date(at(NEXT, '05:00:00')).getTime())
  // 01:30 đêm không thuộc ngày hôm sau.
  assert.deepEqual((await report(NEXT)).rows, [])
})

test('bàn bỏ có hai lượt: đủ hai lượt, tiền bằng tổng hai đơn, không có lượt từ chối và đơn đã thu', async () => {
  const row = (await report()).rows.find((x) => x.session_id === ids.main)
  assert.equal(row.table_label, 'S23, S24')
  assert.equal(row.customer_name, 'Anh Hùng')
  assert.equal(row.closed_by_name, 'Thu ngân')
  assert.equal(new Date(row.closed_at).getTime(), new Date(at(D, '19:42:00')).getTime())
  assert.equal(new Date(row.opened_at).getTime(), new Date(at(D, '18:00:00')).getTime())
  assert.equal(row.amount, 315000)
  assert.equal(row.items_qty, 9) // 5 bia + 1 gà + 2 lạc tặng + 1 lẩu; 3 món đã bỏ không cộng
  assert.deepEqual(row.orders.map((o) => [o.created_by_name, o.order_source, o.amount]),
    [['Lan', 'staff', 195000], [null, 'customer_zalo', 120000]])
  assert.equal(new Date(row.orders[0].created_at).getTime(), new Date(at(D, '18:05:00')).getTime())
  const byName = (a, b) => a.name.localeCompare(b.name, 'vi')
  assert.deepEqual([...row.orders[0].items].sort(byName), [
    { name: 'Bia hơi', toppings: [], quantity: 5, amount: 75000, voided: false, gift: false },
    { name: 'Gà nướng', toppings: ['Sốt cay', 'Rau'], quantity: 1, amount: 120000, voided: false, gift: false },
    { name: 'Lạc rang', toppings: [], quantity: 2, amount: 0, voided: false, gift: true },
    { name: 'Món bỏ', toppings: [], quantity: 3, amount: 0, voided: true, gift: false },
  ].sort(byName))
  assert.deepEqual(row.orders[1].items.map((i) => i.name), ['Lẩu thái'])
})

test('mọi món đã bỏ riêng: vẫn hiện; tên khách lấy từ đặt bàn; tên người không bao giờ là email', async () => {
  const r = await report()
  const row = r.rows.find((x) => x.session_id === ids.allVoided)
  assert.equal(row.customer_name, 'Chị Mai')
  assert.equal(row.closed_by_name, 'Thu ngân')
  assert.deepEqual([row.items_qty, row.amount], [0, 0])
  assert.equal(row.orders[0].created_by_name, 'Chủ quán')
  assert.deepEqual(row.orders[0].items, [{ name: 'Khoai', toppings: [], quantity: 2, amount: 0, voided: true, gift: false }])
  assert.equal(r.rows.find((x) => x.session_id === ids.late).customer_name, null)
  assert.ok(!JSON.stringify(r).includes('@'))
})

test('kỳ không có dữ liệu: rows rỗng, tổng 0', async () => {
  const r = await report(EMPTY_DAY)
  assert.deepEqual(r.rows, [])
  assert.deepEqual(r.totals, { tables: 0, items_qty: 0, amount: 0 })
})

test('quyền: thu ngân và quản lý xem được; phục vụ, quán khác, anon thì không', async () => {
  for (const uid of [cashier, manager]) assert.equal((await report(D, D, s1, uid)).totals.tables, 3)
  assert.equal((await report(D, D, s2, owner2)).totals.amount, 999000)
  for (const uid of [staff, owner2]) await assert.rejects(report(D, D, s1, uid), /Không có quyền/)
  await assert.rejects(as(null, () =>
    db.query('SELECT report_abandoned_tables($1, $2::date, $2::date)', [s1, D]), 'anon'), /permission denied/)
})

test('số lượt: đặt trước / ghi tay không mang số; lượt bị từ chối và đơn đã thu vẫn được đếm', async () => {
  const day = '2026-04-10'
  const s = await session({ closedAt: at(day, '20:00:00'), openedAt: at(day, '17:00:00') })
  const add = async (hms, source, extra = {}) =>
    line(await order(s, { total: 1000, createdAt: at(day, hms), source, ...extra }), { name: source, price: 1000 })
  await add('17:00:00', 'reservation_preorder')
  await add('17:10:00', 'customer_zalo', { rejectedAt: at(day, '17:11:00') })
  await add('17:20:00', 'staff')
  await add('17:30:00', 'pos')
  await add('17:40:00', 'customer_zalo', { status: 'paid', paidAt: at(day, '17:50:00') })
  await add('17:45:00', 'staff')
  const [row] = (await report(day)).rows
  assert.deepEqual(row.orders.map((o) => [o.order_source, o.turn_no]),
    [['reservation_preorder', null], ['staff', 2], ['pos', null], ['staff', 4]])
})

test('kỳ sai thì báo lỗi', async () => {
  await assert.rejects(report(NEXT, D), /Kỳ báo cáo không hợp lệ/)
  await assert.rejects(report(null, D), /Thiếu quán hoặc kỳ/)
})
