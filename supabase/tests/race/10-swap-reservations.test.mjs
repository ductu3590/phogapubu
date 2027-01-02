// Kịch bản 10 — Hai khách đặt đổi bàn cho nhau (mig 175) dưới tranh chấp thật.
// Bất biến: mỗi lúc một bàn chỉ giữ cho một khách trong cùng khung giờ; không khách nào mất bàn; thứ tự khoá
// ĐẶT BÀN → BÀN (id tăng dần) nên hai lượt đổi, nhận khách và chuyển bàn không deadlock nhau.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { ITER, SKIP, assertClean, describe, openHarness, report, rid, tally } from './helpers.mjs'

let h

const SWAP = 'public.swap_reservation_tables($1::uuid, $2::uuid, $3::uuid[], $4::uuid[])'
const STALE = 'Bàn của khách vừa thay đổi ở máy khác, xem lại rồi chọn lại'
const ARRIVE = 'public.arrive_reservation($1::uuid)'
const MOVE = 'public.move_reservation_tables($1::uuid, $2::uuid[], $3::uuid[])'

// Khách đã xác nhận, hẹn ngay bây giờ (nhận khách được), đang giữ các bàn đã cho.
async function booked(fx, tableIds) {
  const row = await h.one(
    `INSERT INTO reservations(store_id, customer_name, customer_phone, party_size, arrival_at, client_request_id,
       customer_token_hash, minimum_advance_minutes, booking_horizon_days, slot_interval_minutes,
       default_table_capacity, planning_hold_minutes, reservation_preorder_edit_cutoff_minutes)
     VALUES ($1, 'Khách đặt', '0900000000', 4, now(), $2, $3, 0, 7, 15, 4, 120, 30) RETURNING id, arrival_at`,
    [fx.store, rid(), 'a'.repeat(64)])
  await h.sql("UPDATE reservations SET status = 'confirmed' WHERE id = $1", [row.id])
  for (const table of tableIds) {
    await h.sql(
      `INSERT INTO reservation_tables(reservation_id, store_id, table_id, hold_starts_at, hold_ends_at)
       SELECT id, store_id, $2, arrival_at - interval '60 minutes', arrival_at + interval '120 minutes'
         FROM reservations WHERE id = $1`, [row.id, table])
  }
  return row
}

const held = async (reservation) => (await h.one(
  `SELECT coalesce(array_agg(table_id::text ORDER BY table_id), '{}') AS t
     FROM reservation_tables WHERE reservation_id = $1 AND released_at IS NULL`, [reservation])).t

const assertNoDoubleHold = async (fx, label) => {
  const row = await h.one(
    `SELECT count(*)::int AS n FROM reservation_tables x JOIN reservation_tables y
         ON y.table_id = x.table_id AND y.reservation_id > x.reservation_id AND y.released_at IS NULL
        AND y.hold_starts_at < x.hold_ends_at AND y.hold_ends_at > x.hold_starts_at
      WHERE x.store_id = $1 AND x.released_at IS NULL`, [fx.store])
  assert.equal(row.n, 0, `${label}: một bàn giữ cho hai khách`)
}

before(async () => { if (!SKIP) h = await openHarness() })
after(async () => { if (h) await h.close() })

test(`10a. hai máy cùng đổi một cặp: đúng một bên đổi được, không đổi ngược về chỗ cũ (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, cashier2 } = await fx.actors('cashier1', 'cashier2')
  for (let i = 0; i < ITER; i += 1) {
    const [t1, t2, t3] = [await fx.newTable(), await fx.newTable(), await fx.newTable()]
    const a = await booked(fx, [t1, t3])
    const b = await booked(fx, [t2])
    const before = [await held(a.id), await held(b.id)]
    const results = await h.race([
      () => cashier1.call(SWAP, [a.id, b.id, [t1, t3], [t2]]),
      () => cashier2.call(SWAP, [b.id, a.id, [t2], [t1, t3]]),
    ])
    assert.equal(results.filter((r) => r.ok).length, 1, `vòng ${i}`)
    assert.equal(results.find((r) => !r.ok).message, STALE, `vòng ${i}`)
    assert.deepEqual([await held(a.id), await held(b.id)], [before[1], before[0]], `vòng ${i}`)
  }
  await assertNoDoubleHold(fx, '10a')
  await assertClean(assert, fx, '10a')
}))

test(`10b. đổi bàn ‖ nhận khách: khách ngồi đúng bàn đang giữ, hoặc lượt đổi bị từ chối (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, cashier2 } = await fx.actors('cashier1', 'cashier2')
  const results = tally()
  for (let i = 0; i < ITER; i += 1) {
    const [t1, t2] = [await fx.newTable(), await fx.newTable()]
    const a = await booked(fx, [t1])
    const b = await booked(fx, [t2])
    const [swapped, arrived] = await h.race([() => cashier1.call(SWAP, [a.id, b.id, [t1], [t2]]), () => cashier2.call(ARRIVE, [a.id])])
    results.add(describe(swapped))
    assert.equal(arrived.ok, true, `vòng ${i}: ${arrived.message}`)
    const seat = await h.one(
      `SELECT array_agg(st.table_id::text) AS t FROM session_tables st JOIN reservations r ON r.session_id = st.session_id
        WHERE r.id = $1`, [a.id])
    assert.deepEqual(seat.t, [swapped.ok ? t2 : t1], `vòng ${i}: khách ngồi sai bàn`)
    assert.deepEqual(await held(b.id), [swapped.ok ? t1 : t2], `vòng ${i}: khách kia mất bàn`)
  }
  report('10b đổi bàn ‖ nhận khách', { 'bên đổi nhận': results })
  await assertClean(assert, fx, '10b')
}))

test(`10c. đổi bàn ‖ chuyển khách kia sang bàn trống: đúng một bên được, không bàn nào giữ đôi (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, cashier2 } = await fx.actors('cashier1', 'cashier2')
  for (let i = 0; i < ITER; i += 1) {
    const [t1, t2, t3] = [await fx.newTable(), await fx.newTable(), await fx.newTable()]
    const a = await booked(fx, [t1])
    const b = await booked(fx, [t2])
    const [swapped, moved] = await h.race([
      () => cashier1.call(SWAP, [a.id, b.id, [t1], [t2]]),
      () => cashier2.call(MOVE, [b.id, [t2], [t3]]),
    ])
    assert.equal(Number(swapped.ok) + Number(moved.ok), 1, `vòng ${i}: ${swapped.message ?? ''} ${moved.message ?? ''}`)
    assert.equal((swapped.ok ? moved : swapped).message, STALE, `vòng ${i}`)
    assert.deepEqual([await held(a.id), await held(b.id)], swapped.ok ? [[t2], [t1]] : [[t1], [t3]], `vòng ${i}`)
  }
  await assertNoDoubleHold(fx, '10c')
  await assertClean(assert, fx, '10c')
}))

test(`10d. hai cặp khác nhau đổi cùng lúc: cả hai đều đổi được, không deadlock (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, cashier2 } = await fx.actors('cashier1', 'cashier2')
  for (let i = 0; i < ITER; i += 1) {
    const tables = []
    for (let n = 0; n < 4; n += 1) tables.push(await fx.newTable())
    const [a, b, c, d] = [await booked(fx, [tables[0]]), await booked(fx, [tables[1]]), await booked(fx, [tables[2]]), await booked(fx, [tables[3]])]
    const [x, y] = await h.race([() => cashier1.call(SWAP, [a.id, c.id, [tables[0]], [tables[2]]]), () => cashier2.call(SWAP, [d.id, b.id, [tables[3]], [tables[1]]])])
    assert.equal(x.ok && y.ok, true, `vòng ${i}: ${x.message ?? ''} ${y.message ?? ''}`)
    const all = (await Promise.all([a, b, c, d].map((r) => held(r.id)))).flat().sort()
    assert.deepEqual(all, [...tables].sort(), `vòng ${i}: thừa hoặc thiếu bàn`)
  }
  await assertNoDoubleHold(fx, '10d')
  await assertClean(assert, fx, '10d')
}))
