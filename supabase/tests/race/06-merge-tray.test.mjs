// Kịch bản 6 — Nhập mâm (mig 161) dưới tranh chấp thật.
// Bất biến: tên khách / ghi chú vừa gõ không bao giờ biến mất im lặng (hoặc được mang sang mâm đích, hoặc người gõ
// được báo bàn đã đóng); thứ tự khoá PHIÊN → ĐẶT BÀN → ĐƠN, nên không deadlock với duyệt món đặt trước.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { ITER, SKIP, assertClean, describe, openHarness, report, rid, tally } from './helpers.mjs'

let h

const MERGE = 'public.merge_session_into_tray($1::uuid, $2::uuid)'
const SET_INFO = 'public.set_session_info($1::uuid, $2::text, $3::text)'
const RELEASE = 'public.release_reservation_preorder($1::uuid, $2::integer, $3::uuid)'
const CLOSED = 'Bàn đã đóng, không sửa được nữa'

const merge = (actor, source, target) => actor.call(MERGE, [source, target])
const setInfo = (actor, session, name, note) => actor.call(SET_INFO, [session, name, note])
const info = (session) => h.one('SELECT customer_name, note FROM table_sessions WHERE id = $1', [session])

// Khách đặt bàn ĐÃ ĐẾN, ngồi vào `session`, có món đặt trước chờ duyệt. Đi đúng đường trạng thái
// pending → confirmed → arrived để trigger của mig 067 tự gắn đơn vào phiên.
async function arrivedPreorder(fx, session) {
  const reservation = (await h.one(
    `INSERT INTO reservations(store_id, customer_name, customer_phone, party_size, arrival_at, client_request_id,
       customer_token_hash, minimum_advance_minutes, booking_horizon_days, slot_interval_minutes,
       default_table_capacity, planning_hold_minutes, reservation_preorder_edit_cutoff_minutes)
     VALUES ($1, 'Anh Long', '0900000000', 6, now(), $2, $3, 0, 7, 15, 4, 120, 30) RETURNING id`,
    [fx.store, rid(), 'a'.repeat(64)])).id
  await h.sql("UPDATE reservations SET status = 'confirmed' WHERE id = $1", [reservation])
  const { price, name, id: menuId } = fx.menu.beer
  const order = (await h.one(
    `INSERT INTO orders(store_id, reservation_id, order_source, order_type, status, total_amount, payment_amount,
                        payment_method, preorder_revision)
     VALUES ($1, $2, 'reservation_preorder', 'dine_in', 'pending', $3, $3, 'cash', 1) RETURNING id`,
    [fx.store, reservation, price])).id
  await h.sql(
    'INSERT INTO order_items(order_id, menu_item_id, item_name, item_price, quantity) VALUES ($1, $2, $3, $4, 1)',
    [order, menuId, name, price])
  await h.sql(
    `INSERT INTO reservation_preorder_revisions(order_id, store_id, reservation_id, revision, items_snapshot,
       total_amount, actor_kind, client_request_id)
     VALUES ($1, $2, $3, 1, '[]', $4, 'customer', $5)`, [order, fx.store, reservation, price, rid()])
  await h.sql("UPDATE reservations SET status = 'arrived', session_id = $2, arrived_at = now() WHERE id = $1",
    [reservation, session])
  const row = await h.one('SELECT session_id FROM orders WHERE id = $1', [order])
  assert.equal(row.session_id, session, 'dựng mẫu: đơn đặt trước phải vào phiên khi khách đến')
  return { reservation, order }
}

const assertMovedTo = async (target, { reservation, order }, label) => {
  assert.deepEqual(await h.one(
    `SELECT o.session_id AS order_session, r.session_id AS booking_session, o.status
       FROM orders o JOIN reservations r ON r.id = o.reservation_id WHERE o.id = $1 AND r.id = $2`,
    [order, reservation]),
  { order_session: target, booking_session: target, status: 'confirmed' }, label)
}

before(async () => { if (!SKIP) h = await openHarness() })
after(async () => { if (h) await h.close() })

test(`6a. nhập mâm ‖ sửa mâm NGUỒN: hoặc được mang sang, hoặc báo bàn đã đóng (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, staff } = await fx.actors('cashier1', 'staff')
  const results = tally()
  for (let i = 0; i < ITER; i += 1) {
    const src = await fx.openSession()
    const dst = await fx.openSession()
    const [merged, edited] = await h.race([
      () => merge(cashier1, src.session, dst.session),
      () => setInfo(staff, src.session, 'Chị Hoa', 'ít đá'),
    ])
    assert.equal(merged.ok, true, `vòng ${i}: ${merged.message}`)
    results.add(describe(edited))
    const target = await info(dst.session)
    if (edited.ok) {
      assert.deepEqual(target, { customer_name: 'Chị Hoa', note: 'ít đá' }, `vòng ${i}: sửa trước thì phải được mang sang`)
    } else {
      assert.equal(edited.message, CLOSED, `vòng ${i}`)
      assert.deepEqual(target, { customer_name: null, note: null })
    }
  }
  report('6a nhập mâm ‖ sửa mâm nguồn', { 'bên sửa nhận': results })
  // "Bàn đã đóng" là lỗi nghiệp vụ; assertClean vẫn bắt deadlock và lỗi bẩn.
  await assertClean(assert, fx, '6a')
}))

test(`6a. nhập mâm ‖ sửa mâm ĐÍCH: ghi chú vừa gõ và tên mang từ nguồn đều còn (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, staff } = await fx.actors('cashier1', 'staff')
  for (let i = 0; i < ITER; i += 1) {
    const src = await fx.openSession()
    const dst = await fx.openSession()
    assert.equal((await setInfo(staff, src.session, 'Chị Hoa', null)).ok, true)
    const [merged, edited] = await h.race([
      () => merge(cashier1, src.session, dst.session),
      () => setInfo(staff, dst.session, null, 'gần cửa'),
    ])
    assert.equal(merged.ok && edited.ok, true, `vòng ${i}: ${merged.message ?? ''} ${edited.message ?? ''}`)
    assert.deepEqual(await info(dst.session), { customer_name: 'Chị Hoa', note: 'gần cửa' }, `vòng ${i}`)
  }
  await assertClean(assert, fx, '6a đích')
}))

test('6a. dựng xen kẽ: sửa chưa commit → nhập mâm chờ rồi mang sang; nhập chưa commit → sửa nguồn bị báo đóng', { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, staff } = await fx.actors('cashier1', 'staff')
  for (const side of ['source', 'target']) {
    const src = await fx.openSession()
    const dst = await fx.openSession()
    await staff.begin()
    assert.equal((await setInfo(staff, side === 'source' ? src.session : dst.session, 'Chị Hoa', 'ít đá')).ok, true)
    const pending = merge(cashier1, src.session, dst.session)
    await h.waitBlocked(cashier1)
    await staff.commit()
    const merged = await pending
    assert.equal(merged.ok, true, `${side}: ${merged.message}`)
    assert.deepEqual(await info(dst.session), { customer_name: 'Chị Hoa', note: 'ít đá' }, side)
  }

  const src = await fx.openSession()
  const dst = await fx.openSession()
  await cashier1.begin()
  assert.equal((await merge(cashier1, src.session, dst.session)).ok, true)
  const pending = setInfo(staff, src.session, 'Muộn', null)
  await h.waitBlocked(staff)
  await cashier1.commit()
  const late = await pending
  assert.equal(late.ok, false)
  assert.equal(late.message, CLOSED)
  await assertClean(assert, fx, '6a xen kẽ')
}))

test('6b. dựng xen kẽ: duyệt món đặt trước đã khoá đặt bàn → nhập mâm chờ ở đặt bàn, chưa giữ đơn', { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { owner, cashier1 } = await fx.actors('owner', 'cashier1')
  const src = await fx.openSession()
  const dst = await fx.openSession()
  const booked = await arrivedPreorder(fx, src.session)

  // Dừng release_reservation_preorder ngay sau bước khoá đầu tiên của nó (đặt bàn) bằng cách giữ sẵn khoá đó
  // trong cùng giao dịch, rồi mới gọi hàm thật.
  await owner.begin()
  await owner.client.query('RESET ROLE')
  await owner.client.query('SELECT 1 FROM reservations WHERE id = $1 FOR UPDATE', [booked.reservation])
  await owner.client.query('SET ROLE authenticated')
  const pending = merge(cashier1, src.session, dst.session)
  await h.waitBlocked(cashier1)
  const released = await owner.call(RELEASE, [booked.order, 1, rid()])
  if (released.ok) await owner.commit()
  else await owner.rollback()
  const merged = await pending

  assert.equal(released.ok, true, released.message)
  assert.equal(merged.ok, true, merged.message)
  await assertMovedTo(dst.session, booked, '6b xen kẽ')
  await assertClean(assert, fx, '6b xen kẽ')
}))

test(`6b. nhập mâm ‖ duyệt món đặt trước của mâm nguồn: đơn và đặt bàn cùng sang đích (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { owner, cashier1 } = await fx.actors('owner', 'cashier1')
  for (let i = 0; i < ITER; i += 1) {
    const src = await fx.openSession()
    const dst = await fx.openSession()
    const booked = await arrivedPreorder(fx, src.session)
    const [merged, released] = await h.race([
      () => merge(cashier1, src.session, dst.session),
      () => owner.call(RELEASE, [booked.order, 1, rid()]),
    ])
    assert.equal(merged.ok && released.ok, true, `vòng ${i}: ${merged.message ?? ''} ${released.message ?? ''}`)
    await assertMovedTo(dst.session, booked, `vòng ${i}`)
  }
  await assertClean(assert, fx, '6b')
}))
