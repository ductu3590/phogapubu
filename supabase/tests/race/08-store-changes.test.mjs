// Kịch bản 8 — lớp đọc mới (mig 170–171): cơ sở dữ liệu tự báo "vừa đổi cái gì", màn hình chỉ đọc lại phần đó.
// Bất biến: đổi gì hiện trên POS / màn nhân viên đều phải để lại dòng báo; đơn chốt trễ không bị lọt; báo tin không bao giờ
// làm hoặc bắt đơn, tiền phải chờ. Kênh tín hiệu thật (Realtime) kiểm ở scripts/thu-tai/kiem-dung.sh.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { SKIP, assertClean, openHarness, rid, sleep } from './helpers.mjs'

let h
before(async () => { if (!SKIP) h = await openHarness() })
after(async () => { if (h) await h.close() })
const kich = (ten, chay) => test(ten, { skip: SKIP }, () => h.withStore({}, chay))

const NONE = '00000000-0000-0000-0000-000000000000'
const since = async (actor, store, cursor) => {
  const r = await actor.call('public.pos_changes_since($1::uuid, $2::jsonb)', [store, cursor ? JSON.stringify(cursor) : null])
  assert.equal(r.ok, true, r.message)
  return r.value
}
const read = (actor, store, ids = null) => actor.call('public.read_open_sessions($1::uuid, $2::uuid[])', [store, ids])

/** Chạy `change` rồi trả các dòng báo mới, dạng "chủ đề" hoặc "chủ đề:khoá", đã xếp. */
async function changesOf(actor, store, change) {
  const { cursor } = await since(actor, store, null)
  const known = new Set((await since(actor, store, cursor)).changes.map((c) => c.i))
  await change()
  const { changes } = await since(actor, store, cursor)
  return changes.filter((c) => !known.has(c.i)).map((c) => (c.k === NONE ? c.t : `${c.t}:${c.k}`)).sort()
}

const reservation = async (store, extra = {}) => (await h.one(
  `INSERT INTO reservations(store_id, status, customer_name, customer_phone, party_size, arrival_at, client_request_id,
     customer_token_hash, minimum_advance_minutes, booking_horizon_days, slot_interval_minutes, default_table_capacity,
     planning_hold_minutes, reservation_preorder_edit_cutoff_minutes)
   VALUES ($1, 'pending', $2, '0900000001', 4, now() + interval '5 hours', $3, repeat('0', 64), 30, 7, 30, 6, 180, 30)
   RETURNING id`, [store, extra.name ?? 'Khách thử', rid()])).id

kich('8a. bill giống từng chữ bản đang chạy trước mig 171, và lọc đúng phiên được hỏi', async (fx) => {
  const { cashier1 } = await fx.actors('cashier1')
  const a = await fx.openSession()
  const b = await fx.openSession({ lines: [['beer', 5]] })
  await cashier1.call('public.pos_set_order_item_quantity($1::uuid, $2::integer, $3::text)', [b.items[0], 3, 'gõ nhầm'])
  await cashier1.call('public.request_item_void($1::uuid, $2::integer, $3::text)', [a.items[1], 1, 'Khách đổi ý'])

  // Bản chụp là thân hàm TRƯỚC mig 166; vá đúng bằng file mig 166 để ra bản đang chạy trước 171.
  const sql = async (path) => (await readFile(new URL(path, import.meta.url), 'utf8'))
    .replaceAll('\r\n', '\n').replaceAll('public.list_open_table_sessions(', 'public.race_list_before_171(')
  await h.sql(await sql('../prod-defs/166/list_open_table_sessions.sql'))
  await h.sql(await sql('../../migrations/166_open_sessions_void_request.sql'))
  await h.sql('GRANT EXECUTE ON FUNCTION public.race_list_before_171(uuid) TO authenticated')
  try {
    const before171 = (await cashier1.call('public.race_list_before_171($1::uuid)', [fx.store])).value
    // Mig 172 thêm served_at / served_by_name vào từng món; ngoài hai trường đó phải giống hệt.
    const withoutServed = (list) => JSON.parse(JSON.stringify(list, (key, v) => (key === 'mine' || key.startsWith('served_') ? undefined : v)))
    const listed = withoutServed((await cashier1.call('public.list_open_table_sessions($1::uuid)', [fx.store])).value)
    const fresh = withoutServed((await read(cashier1, fx.store)).value)
    assert.equal(before171.length, 2)
    assert.equal(JSON.stringify(listed), JSON.stringify(before171))
    assert.equal(JSON.stringify(fresh), JSON.stringify(before171))
    assert.deepEqual(withoutServed((await read(cashier1, fx.store, [b.session])).value), before171.filter((s) => s.session_id === b.session))
    assert.deepEqual((await read(cashier1, fx.store, [])).value, [])
  } finally {
    await h.sql('DROP FUNCTION public.race_list_before_171(uuid)')
  }
})

kich('8b. đơn ghi trước mà chốt sau không bị lọt, và hai đơn cùng quán không chờ nhau', async (fx) => {
  const { cashier1, cashier2, owner } = await fx.actors('cashier1', 'cashier2', 'owner')
  const slow = await fx.openSession()
  const quick = await fx.openSession()
  const { cursor } = await since(owner, fx.store, null)
  const note = (actor, session, text) =>
    actor.client.query('RESET ROLE').then(() => actor.client.query('UPDATE table_sessions SET note = $2 WHERE id = $1', [session, text]))

  await cashier1.begin()
  await note(cashier1, slow.session, 'a')
  const started = performance.now()
  await note(cashier2, quick.session, 'b') // không được đứng chờ giao dịch còn mở ở trên
  assert.ok(performance.now() - started < 1000)

  const middle = await since(owner, fx.store, cursor)
  assert.deepEqual(middle.changes.map((c) => c.k), [quick.session])
  const seen = new Set(middle.changes.map((c) => c.i))
  await cashier1.commit()
  const later = await since(owner, fx.store, middle.cursor)
  assert.deepEqual(later.changes.filter((c) => !seen.has(c.i)).map((c) => c.k), [slow.session])
})

kich('8c. chỉ người của quán hỏi được, không ai đọc thẳng bảng báo', async (fx) => {
  const other = await h.newStore()
  try {
    const { staff } = await fx.actors('staff')
    const outsider = await other.actor('owner')
    const guest = await fx.actor('customer')
    assert.equal((await staff.call('public.pos_changes_since($1::uuid, NULL)', [fx.store])).ok, true)
    for (const expr of ['public.pos_changes_since($1::uuid, NULL)', 'public.read_open_sessions($1::uuid, NULL)']) {
      assert.match((await outsider.call(expr, [fx.store])).message, /Không có quyền/)
      assert.match((await guest.call(expr, [fx.store])).message, /permission denied/)
    }
    assert.match((await staff.call('(SELECT count(*) FROM public.store_changes)')).message, /permission denied/)
    assert.match((await staff.call("public.mark_store_change($1::uuid, 'phien', NULL)", [fx.store])).message, /permission denied/)
  } finally {
    await other.close()
  }
})

kich('8d. một đơn nhiều món chỉ báo một lần', async (fx) => {
  const { staff } = await fx.actors('staff')
  const table = await fx.newTable()
  const items = JSON.stringify([['beer', 1], ['hotpot', 2], ['beer', 3]].map(([k, quantity]) => ({ menu_item_id: fx.menu[k].id, quantity })))
  let session
  const got = await changesOf(staff, fx.store, async () => {
    const r = await staff.call("public.staff_create_order($1::uuid, $2::jsonb, 'cash', $3::uuid)", [table, items, rid()])
    assert.equal(r.ok, true, r.message)
    session = (await h.one('SELECT session_id FROM orders WHERE id = $1', [r.value.order_id])).session_id
  })
  assert.deepEqual(got, [`phien:${session}`])
})

kich('8e. mỗi thứ hiện trên màn hình đều báo đúng chủ đề', async (fx) => {
  const { owner, cashier1, staff } = await fx.actors('owner', 'cashier1', 'staff')
  const s = await fx.openSession({ lines: [['hotpot', 1], ['beer', 5]] })
  const t = await fx.openSession()
  const expect = async (label, change, want) => assert.deepEqual(await changesOf(owner, fx.store, change), [...want].sort(), label)
  const call = async (actor, expr, params) => { const r = await actor.call(expr, params); assert.equal(r.ok, true, r.message); return r.value }
  const bill = `phien:${s.session}`

  let request
  await expect('xin huỷ món', async () => {
    request = (await call(staff, 'public.request_item_void($1::uuid, 2, $2::text)', [s.items[1], 'Khách đổi ý'])).request_id
  }, [bill])
  await expect('từ chối huỷ', () => call(cashier1, 'public.decide_item_void($1::uuid, false)', [request]), [bill])
  await expect('giảm số lượng', () => call(cashier1, 'public.pos_set_order_item_quantity($1::uuid, 4, $2::text)', [s.items[1], 'x']), [bill])
  await expect('ghép mâm báo cả hai', () => call(cashier1, 'public.merge_session_into_tray($1::uuid, $2::uuid)', [t.session, s.session]),
    [bill, `phien:${t.session}`])

  const from = await fx.openSession()
  const to = await fx.openSession()
  await expect('đơn dời sang phiên khác: bill cũ cũng phải đọc lại', () => h.sql(
    'UPDATE orders SET session_id = $2 WHERE id = $1', [from.order, to.session]), [`phien:${from.session}`, `phien:${to.session}`])

  await expect('khách gọi', () => h.sql(
    "INSERT INTO service_requests(store_id, table_id, table_number, session_id, type) VALUES ($1, $2, 'R1', $3, 'call_staff')", [fx.store, s.table, s.session]), ['goi'])
  await expect('mở ca', () => h.sql(
    'INSERT INTO cash_shifts(store_id, opened_by, opening_cash) VALUES ($1, $2, 0)', [fx.store, fx.users.owner]), ['ca'])
  await expect('đổi giá món', () => h.sql('UPDATE menu_items SET price = 16000 WHERE id = $1', [fx.menu.beer.id]), ['thuc_don'])
  await expect('đổi tên bàn', () => h.sql("UPDATE tables SET table_number = 'Tên mới' WHERE id = $1", [s.table]), ['so_do'])
  await expect('đổi cài đặt quán', () => h.sql('UPDATE stores SET table_layout_version = table_layout_version + 1 WHERE id = $1', [fx.store]), ['so_do'])
  await expect('đổi luật xuống bếp', () => h.sql(
    'UPDATE store_workflow_settings SET require_cash_shift = NOT require_cash_shift WHERE store_id = $1', [fx.store]), ['so_do'])
  await expect('ghi lại y như cũ', () => h.sql('UPDATE menu_items SET price = price WHERE id = $1', [fx.menu.beer.id]), [])

  let booking
  await expect('đặt bàn mới', async () => { booking = await reservation(fx.store) }, ['dat_ban'])
  await expect('gán bàn cho đặt bàn', () => h.sql(
    `INSERT INTO reservation_tables(store_id, reservation_id, table_id, assigned_by, hold_starts_at, hold_ends_at)
     VALUES ($1, $2, $3, $4, now() + interval '4 hours', now() + interval '7 hours')`,
    [fx.store, booking, s.table, fx.users.owner]), ['dat_ban'])

  const { id: order } = await h.one(`INSERT INTO orders(store_id, status, total_amount, payment_method, order_source)
    VALUES ($1, 'pending', 15000, 'cash', 'customer_zalo') RETURNING id`, [fx.store])
  await expect('đơn không gắn bàn', () => h.sql("UPDATE orders SET status = 'confirmed' WHERE id = $1", [order]), [`don:${order}`])
})

kich('8f. phiếu in trôi chảy thì không báo, phiếu lỗi mới báo', async (fx) => {
  const { owner } = await fx.actors('owner')
  let job
  assert.deepEqual(await changesOf(owner, fx.store, async () => {
    job = (await h.one(`INSERT INTO print_jobs(store_id, kind, dedupe_key, created_by)
      VALUES ($1, 'bill', $2, $3) RETURNING id`, [fx.store, rid(), fx.users.owner])).id
    await h.sql("UPDATE print_jobs SET status = 'printing' WHERE id = $1", [job])
  }), [])
  assert.deepEqual(await changesOf(owner, fx.store, () => h.sql("UPDATE print_jobs SET status = 'failed', error = 'hết giấy' WHERE id = $1", [job])), ['in'])
})

kich('8g. phiên của khách đặt bàn đóng thì hàng đợi đặt bàn được báo', async (fx) => {
  const { owner } = await fx.actors('owner')
  const s = await fx.openSession()
  const booking = await reservation(fx.store)
  await h.sql("SET session_replication_role = replica")
  await h.sql("UPDATE reservations SET session_id = $2, status = 'arrived', arrived_at = now() WHERE id = $1", [booking, s.session])
  await h.sql('SET session_replication_role = origin')
  // Đóng thẳng phiên, KHÔNG đụng dòng đặt bàn: tin `dat_ban` chỉ có thể đến từ trigger của phiên.
  const got = await changesOf(owner, fx.store, () => h.sql(
    "UPDATE table_sessions SET status = 'closed', closed_at = now(), close_reason = 'staff_reset' WHERE id = $1", [s.session]))
  assert.deepEqual(got, ['dat_ban', `phien:${s.session}`])
})

kich('8h. phần báo tin hỏng thì đơn và tiền vẫn chạy', async (fx) => {
  const { staff, cashier1 } = await fx.actors('staff', 'cashier1')
  const table = await fx.newTable()
  await h.sql('ALTER TABLE store_changes ADD CONSTRAINT race_pha CHECK (false) NOT VALID')
  try {
    const items = JSON.stringify([{ menu_item_id: fx.menu.beer.id, quantity: 2 }])
    const made = await staff.call("public.staff_create_order($1::uuid, $2::jsonb, 'cash', $3::uuid)", [table, items, rid()])
    assert.equal(made.ok, true, made.message)
    const { session_id: session } = await h.one('SELECT session_id FROM orders WHERE id = $1', [made.value.order_id])
    const paid = await cashier1.call('public.collect_table_bill($1::uuid[], $2::jsonb, NULL, $3::uuid)',
      [[session], JSON.stringify([{ instrument: 'cash', amount: 30000 }]), rid()])
    assert.equal(paid.ok, true, paid.message)
  } finally {
    await h.sql('ALTER TABLE store_changes DROP CONSTRAINT race_pha')
  }
  await assertClean(assert, fx, '8h')
})

kich('8i. con trỏ quá một giờ thì báo tải lại đầy đủ; dòng cũ quá hai giờ được dọn', async (fx) => {
  const { staff } = await fx.actors('staff')
  const { cursor } = await since(staff, fx.store, null)
  const stale = await since(staff, fx.store, { ...cursor, at: new Date(Date.now() - 61 * 60_000).toISOString() })
  assert.equal(stale.reload, true)
  await fx.openSession()
  await h.sql("UPDATE store_changes SET at = now() - interval '3 hours' WHERE store_id = $1", [fx.store])
  for (let i = 0; i < 2000 && await h.num('SELECT count(*) FROM store_changes WHERE store_id = $1', [fx.store]); i += 1) {
    await since(staff, fx.store, cursor)
    if (i % 200 === 199) await sleep(1)
  }
  assert.equal(await h.num('SELECT count(*) FROM store_changes WHERE store_id = $1', [fx.store]), 0)
})
