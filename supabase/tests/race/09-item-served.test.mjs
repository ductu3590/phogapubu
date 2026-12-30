// Kịch bản 9 — xác nhận món đã ra (mig 172). Bất biến: chỉ theo dõi, không bao giờ đổi tiền hay trạng thái đơn, và không
// chờ hay khoá chéo với việc thu tiền.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { SKIP, assertClean, openHarness, rid } from './helpers.mjs'

let h
before(async () => { if (!SKIP) h = await openHarness() })
after(async () => { if (h) await h.close() })
const kich = (ten, chay) => test(ten, { skip: SKIP }, () => h.withStore({}, chay))

const mark = (actor, item, served = true) => actor.call('public.set_item_served($1::uuid, $2::boolean)', [item, served])
const quantity = (actor, item, n) => actor.call('public.pos_set_order_item_quantity($1::uuid, $2::integer, $3::text)', [item, n, 'gõ nhầm'])
const itemIn = async (actor, store, id) => {
  const r = await actor.call('public.read_open_sessions($1::uuid, NULL)', [store])
  assert.equal(r.ok, true, r.message)
  return r.value.flatMap((s) => s.orders).flatMap((o) => o.items).find((i) => i.id === id)
}

kich('9a. xác nhận, giữ người bấm trước, bỏ xác nhận; tiền và đơn không đổi', async (fx) => {
  const { staff, cashier1 } = await fx.actors('staff', 'cashier1')
  await h.sql("UPDATE mevo_operators SET display_name = 'Trần Thị Lan' WHERE user_id = $1", [fx.users.staff])
  const s = await fx.openSession()
  const orders = () => h.sql('SELECT status, total_amount, payment_received_at, updated_at FROM orders WHERE session_id = $1', [s.session])
  const before172 = await orders()
  assert.deepEqual([(await itemIn(staff, fx.store, s.items[1])).served_at, (await itemIn(staff, fx.store, s.items[1])).served_by_name], [null, null])

  assert.equal((await mark(staff, s.items[1])).ok, true)
  const first = await itemIn(cashier1, fx.store, s.items[1])
  assert.ok(first.served_at)
  assert.equal(first.served_by_name, 'Trần Thị Lan')
  assert.equal((await itemIn(cashier1, fx.store, s.items[0])).served_at, null)

  assert.equal((await mark(cashier1, s.items[1])).ok, true)
  assert.deepEqual(await itemIn(cashier1, fx.store, s.items[1]), first)
  assert.deepEqual(await orders(), before172)

  assert.equal((await mark(staff, s.items[1], false)).ok, true)
  assert.equal((await itemIn(staff, fx.store, s.items[1])).served_at, null)
})

kich('9b. thu ngân tăng số lượng thì món về chưa ra, giảm thì vẫn đã ra', async (fx) => {
  const { staff, cashier1 } = await fx.actors('staff', 'cashier1')
  const s = await fx.openSession({ lines: [['beer', 3]] })
  await mark(staff, s.items[0])
  assert.equal((await quantity(cashier1, s.items[0], 2)).ok, true)
  assert.ok((await itemIn(staff, fx.store, s.items[0])).served_at)
  assert.equal((await quantity(cashier1, s.items[0], 5)).ok, true)
  assert.equal((await itemIn(staff, fx.store, s.items[0])).served_at, null)
  await mark(staff, s.items[0])
  assert.ok((await itemIn(staff, fx.store, s.items[0])).served_at)
})

kich('9c. từ chối: quán khác, khách, món đã huỷ, lượt chưa duyệt, bàn đã đóng', async (fx) => {
  const { staff, cashier1 } = await fx.actors('staff', 'cashier1')
  const other = await h.newStore()
  try {
    const s = await fx.openSession()
    assert.match((await mark(await other.actor('staff'), s.items[0])).message, /không có quyền/)
    assert.match((await mark(await fx.actor('customer'), s.items[0])).message, /permission denied/)
    assert.match((await mark(staff, rid())).message, /Không tìm thấy món/)

    const voided = await cashier1.call("public.pos_void_order_item($1::uuid, 'cancelled', 'x')", [s.items[0]])
    assert.equal(voided.ok, true, voided.message)
    assert.match((await mark(staff, s.items[0])).message, /Món đã huỷ/)

    await h.sql("UPDATE store_workflow_settings SET kitchen_release_policy = 'pos_confirmation' WHERE store_id = $1", [fx.store])
    await h.sql("UPDATE orders SET status = 'pending', order_source = 'customer_zalo' WHERE id = $1", [s.order])
    assert.match((await mark(staff, s.items[1])).message, /chưa được duyệt/)
    await h.sql("UPDATE orders SET status = 'confirmed' WHERE id = $1", [s.order])
    assert.equal((await mark(staff, s.items[1])).ok, true)

    await h.sql("UPDATE table_sessions SET status = 'closed', closed_at = now(), close_reason = 'staff_reset' WHERE id = $1", [s.session])
    assert.match((await mark(staff, s.items[1], false)).message, /Bàn đã đóng/)
  } finally {
    await other.close()
  }
})

kich('9d. đang thu tiền dở vẫn xác nhận được ngay, và chỉ báo đúng bill đó', async (fx) => {
  const { staff, cashier1, owner } = await fx.actors('staff', 'cashier1', 'owner')
  const s = await fx.openSession({ lines: [['beer', 2]] })
  const since = async (cursor) => (await owner.call('public.pos_changes_since($1::uuid, $2::jsonb)', [fx.store, cursor])).value
  const { cursor } = await since(null)
  const known = new Set((await since(JSON.stringify(cursor))).changes.map((c) => c.i))
  await cashier1.begin()
  const paid = await cashier1.call('public.collect_table_bill($1::uuid[], $2::jsonb, NULL, $3::uuid)',
    [[s.session], JSON.stringify([{ instrument: 'cash', amount: 30000 }]), rid()])
  assert.equal(paid.ok, true, paid.message)
  const served = await mark(staff, s.items[0])
  assert.equal(served.ok, true, served.message)
  assert.ok(served.ms < 1000)
  const { changes } = await since(JSON.stringify(cursor))
  assert.deepEqual(changes.filter((c) => !known.has(c.i)).map((c) => `${c.t}:${c.k}`), [`phien:${s.session}`])
  await cashier1.commit()
  await assertClean(assert, fx, '9d')
})

kich('9e. gỡ mig 172 trả read_open_sessions về đúng thân cũ, áp lại được', async () => {
  const file = async (path) => (await readFile(new URL(path, import.meta.url), 'utf8')).replaceAll('\r\n', '\n')
  const def = async () => (await h.one("SELECT pg_get_functiondef('public.read_open_sessions(uuid,uuid[])'::regprocedure) AS d")).d
  const patched = await def()
  await h.sql(await file('../../quay-lui/172.sql'))
  try {
    assert.doesNotMatch(await def(), /served/)
  } finally {
    await h.sql(await file('../../migrations/172_item_served.sql'))
  }
  assert.equal(await def(), patched)
})

kich('9f. mine theo người xem: người gọi, người bấm hộ, người ngoài', async (fx) => {
  const { staff, cashier1, owner } = await fx.actors('staff', 'cashier1', 'owner')
  const s = await fx.openSession()
  await h.sql('UPDATE orders SET created_by = $1 WHERE id = $2', [fx.users.staff, s.order])
  const mine = async (actor) => [(await itemIn(actor, fx.store, s.items[0])).mine, (await itemIn(actor, fx.store, s.items[1])).mine]
  assert.deepEqual(await mine(staff), ['ordered', 'ordered'])
  assert.deepEqual(await mine(cashier1), [null, null])
  assert.equal((await mark(cashier1, s.items[0])).ok, true)
  assert.deepEqual(await mine(cashier1), ['touched', null])
  assert.deepEqual(await mine(staff), ['ordered', 'ordered'])
  assert.deepEqual(await mine(owner), [null, null])
})
