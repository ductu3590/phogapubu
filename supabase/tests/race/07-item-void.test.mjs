// Kịch bản 7 — nhân viên xin huỷ món, thu ngân duyệt (mig 165) dưới tranh chấp thật.
// Bất biến: mỗi yêu cầu chỉ được thực hiện MỘT lần, bill đã thu không đổi món, mỗi món tối đa một yêu cầu chờ, tổng đơn
// luôn khớp dòng món (assertClean). Thứ tự khoá: MÓN → YÊU CẦU → PHIÊN → ĐƠN.
import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { ITER, SKIP, assertClean, describe, openHarness, report, rid, tally } from './helpers.mjs'

let h

const HANDLED = 'Yêu cầu này đã được xử lý'
const NOT_EDITABLE = 'Bill này không còn được điều chỉnh'
const BILL_CHANGED = 'Bill vừa thay đổi ở máy khác, tải lại rồi thử lại'
const BEER = 15000
const HOTPOT = 250000

const ask = (actor, item, quantity) =>
  actor.call('public.request_item_void($1::uuid, $2::integer, $3::text)', [item, quantity, 'Khách đổi ý'])
const decide = (actor, request, approve = true) =>
  actor.call('public.decide_item_void($1::uuid, $2::boolean)', [request, approve])
const voidItem = (actor, item) =>
  actor.call('public.pos_void_order_item($1::uuid, $2::text, $3::text)', [item, 'cancelled', 'Hết đồ'])
const setQuantity = (actor, item, quantity) =>
  actor.call('public.pos_set_order_item_quantity($1::uuid, $2::integer, $3::text)', [item, quantity, 'gõ nhầm'])
const collect = (actor, session, amount) => actor.call(
  'public.collect_table_bill($1::uuid[], $2::jsonb, $3::integer, $4::uuid)',
  [[session], JSON.stringify([{ instrument: 'cash', amount }]), null, rid()])
const merge = (actor, source, target) =>
  actor.call('public.merge_session_into_tray($1::uuid, $2::uuid)', [source, target])
const move = (actor, session, from, to) =>
  actor.call('public.pos_move_session_table($1::uuid, $2::uuid, $3::uuid)', [session, from, to])

const itemRow = (id) => h.one('SELECT quantity, void_type, voided_by FROM order_items WHERE id = $1', [id])
const orderRow = (id) => h.one('SELECT session_id, total_amount FROM orders WHERE id = $1', [id])
const requestsOf = (item) => h.sql(
  'SELECT id, quantity, status, decided_by FROM order_item_void_requests WHERE order_item_id = $1 ORDER BY requested_at, id', [item])
const cutsOf = (item) => h.sql(
  'SELECT old_quantity, new_quantity FROM order_item_quantity_changes WHERE order_item_id = $1 ORDER BY changed_at, id', [item])
const paidAmount = (session) => h.num(
  'SELECT p.total_amount FROM bill_payments p JOIN table_sessions s ON s.bill_payment_id = p.id WHERE s.id = $1', [session])

/** Bàn một lẩu, năm bia (món thử). */
async function openBill(fx) {
  const s = await fx.openSession({ lines: [['hotpot', 1], ['beer', 5]] })
  return { ...s, item: s.items[1] }
}

/** Như openBill, đã có yêu cầu huỷ `quantity` bia đang chờ. */
async function openBillWithRequest(fx, staff, quantity) {
  const s = await openBill(fx)
  const asked = await ask(staff, s.item, quantity)
  assert.equal(asked.ok, true, asked.message)
  return { ...s, request: asked.value.request_id }
}

/**
 * Mở giao dịch của `actor` và giữ sẵn khoá đầu tiên của RPC nó sắp gọi, để máy kia kịp giữ phần khoá của mình rồi mới gọi
 * RPC thật. Hai bên khoá ngược thứ tự thì tới bước đó Postgres báo 40P01.
 */
async function beginHolding(actor, table, id) {
  assert.ok(['table_sessions', 'order_items'].includes(table))
  await actor.begin()
  await actor.client.query('RESET ROLE')
  await actor.client.query(`SELECT 1 FROM ${table} WHERE id = $1 FOR UPDATE`, [id])
  await actor.client.query('SET ROLE authenticated')
}

const endTransaction = (actor, outcome) => (outcome.ok ? actor.commit() : actor.rollback())

before(async () => { if (!SKIP) h = await openHarness() })
after(async () => { if (h) await h.close() })

// ---------------------------------------------------------------------------------------------------
// 7a. Hai thu ngân cùng duyệt một yêu cầu.
// ---------------------------------------------------------------------------------------------------
test(`7a. hai thu ngân cùng duyệt: đúng một bên được, món huỷ một lần (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, cashier2, staff } = await fx.actors('cashier1', 'cashier2', 'staff')
  const losers = tally()
  for (let i = 0; i < ITER; i += 1) {
    const quantity = i % 2 ? 5 : 2 // vòng lẻ huỷ cả dòng, vòng chẵn huỷ một phần
    const s = await openBillWithRequest(fx, staff, quantity)
    const [a, b] = await h.race([() => decide(cashier1, s.request), () => decide(cashier2, s.request)])
    assert.equal([a, b].filter((o) => o.ok).length, 1, `vòng ${i}: đúng một bên duyệt được`)
    const loser = a.ok ? b : a
    losers.add(describe(loser))
    assert.equal(loser.message, HANDLED, `vòng ${i}`)

    const winner = a.ok ? fx.users.cashier1 : fx.users.cashier2
    assert.deepEqual(await requestsOf(s.item), [{ id: s.request, quantity, status: 'approved', decided_by: winner }])
    assert.deepEqual(await itemRow(s.item), quantity === 5
      ? { quantity: 5, void_type: 'cancelled', voided_by: winner }
      : { quantity: 3, void_type: null, voided_by: null }, `vòng ${i}`)
    assert.deepEqual(await cutsOf(s.item), quantity === 5 ? [] : [{ old_quantity: 5, new_quantity: 3 }], `vòng ${i}`)
    assert.equal((await orderRow(s.order)).total_amount, HOTPOT + (5 - quantity) * BEER, `vòng ${i}`)
  }
  report('7a hai thu ngân cùng duyệt', { 'bên thua nhận': losers })
  await assertClean(assert, fx, '7a')
}))

// ---------------------------------------------------------------------------------------------------
// 7b. Duyệt đúng lúc máy khác thu tiền bàn đó.
// ---------------------------------------------------------------------------------------------------
test(`7b. duyệt ‖ thu tiền: huỷ trước thì thu số mới, thu trước thì không huỷ được nữa (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, cashier2, staff } = await fx.actors('cashier1', 'cashier2', 'staff')
  const collects = tally()
  const approvals = tally()
  for (let i = 0; i < ITER; i += 1) {
    const quantity = i % 4 < 2 ? 2 : 5
    const s = await openBillWithRequest(fx, staff, quantity)
    const reduced = s.total - quantity * BEER
    // Vòng chẵn: thu ngân bấm thu số CŨ. Vòng lẻ: thu số ĐÃ TRỪ phần xin huỷ.
    const amount = i % 2 ? reduced : s.total
    const [c, d] = await h.race([() => collect(cashier1, s.session, amount), () => decide(cashier2, s.request)], 4)
    collects.add(`thu ${i % 2 ? 'số mới' : 'số cũ'}: ${describe(c)}`)
    approvals.add(describe(d))

    if (d.ok) assert.equal((await orderRow(s.order)).total_amount, reduced, `vòng ${i}: đã huỷ thì tổng phải giảm`)
    else {
      assert.equal(d.message, NOT_EDITABLE, `vòng ${i}`)
      assert.equal(c.ok && amount === s.total, true, `vòng ${i}: chỉ từ chối duyệt khi bill đã thu số cũ`)
      assert.deepEqual(await itemRow(s.item), { quantity: 5, void_type: null, voided_by: null }, `vòng ${i}: bill đã thu không đổi món`)
      assert.equal((await requestsOf(s.item))[0].status, 'pending', `vòng ${i}: duyệt lỗi thì cả giao dịch quay lại`)
    }
    if (c.ok) assert.equal(await paidAmount(s.session), d.ok ? reduced : s.total, `vòng ${i}: tiền thu phải khớp bill lúc thu`)
    else {
      assert.match(c.message, /Số tiền không khớp bill/, `vòng ${i}`)
      assert.equal((await h.one('SELECT status FROM table_sessions WHERE id = $1', [s.session])).status, 'open')
      // Tải lại rồi thu số đúng thì được.
      const retry = await collect(cashier1, s.session, reduced)
      assert.equal(retry.ok, true, `vòng ${i}: ${retry.message}`)
    }
  }
  report('7b duyệt ‖ thu tiền', { 'bên thu tiền nhận': collects, 'bên duyệt nhận': approvals })
  await assertClean(assert, fx, '7b')
}))

test('7b. dựng xen kẽ: lần thu giữ PHIÊN, lần duyệt giữ MÓN + YÊU CẦU rồi chờ → thu xong, duyệt bị từ chối', { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, cashier2, staff } = await fx.actors('cashier1', 'cashier2', 'staff')
  for (const quantity of [2, 5]) {
    const s = await openBillWithRequest(fx, staff, quantity)
    await beginHolding(cashier1, 'table_sessions', s.session)
    const deciding = decide(cashier2, s.request)
    await h.waitBlocked(cashier2)
    // Lần thu còn phải ghi ĐƠN: lần duyệt mà giữ đơn trước phiên thì chỗ này là deadlock.
    const collected = await collect(cashier1, s.session, s.total)
    await endTransaction(cashier1, collected)
    const decided = await deciding

    assert.equal(collected.ok, true, collected.message)
    assert.equal(decided.message, NOT_EDITABLE)
    assert.deepEqual(await itemRow(s.item), { quantity: 5, void_type: null, voided_by: null })
    assert.equal((await requestsOf(s.item))[0].status, 'pending')
    assert.equal(await paidAmount(s.session), s.total)
  }
  await assertClean(assert, fx, '7b xen kẽ thu trước')
}))

test('7b. dựng xen kẽ: duyệt chưa commit → lần thu chờ; số cũ bị từ chối, số mới thu được', { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, cashier2, staff } = await fx.actors('cashier1', 'cashier2', 'staff')
  for (const quantity of [2, 5]) {
    const s = await openBillWithRequest(fx, staff, quantity)
    await cashier2.begin()
    const decided = await decide(cashier2, s.request)
    const collecting = collect(cashier1, s.session, s.total)
    await h.waitBlocked(cashier1)
    await endTransaction(cashier2, decided)
    const stale = await collecting

    assert.equal(decided.ok, true, decided.message)
    assert.equal(stale.ok, false, 'thu số cũ sau khi món đã huỷ')
    assert.match(stale.message, /Số tiền không khớp bill/)
    const reduced = s.total - quantity * BEER
    const fresh = await collect(cashier1, s.session, reduced)
    assert.equal(fresh.ok, true, fresh.message)
    assert.equal(await paidAmount(s.session), reduced)
  }
  await assertClean(assert, fx, '7b xen kẽ duyệt trước')
}))

// ---------------------------------------------------------------------------------------------------
// 7c. Duyệt đúng lúc máy khác tự Bỏ chính món đó.
// ---------------------------------------------------------------------------------------------------
test(`7c. duyệt ‖ thu ngân tự bỏ món: món bỏ một lần, yêu cầu đóng (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, cashier2, staff } = await fx.actors('cashier1', 'cashier2', 'staff')
  const approvals = tally()
  for (let i = 0; i < ITER; i += 1) {
    const quantity = i % 2 ? 5 : 2
    const s = await openBillWithRequest(fx, staff, quantity)
    const [d, v] = await h.race([() => decide(cashier1, s.request), () => voidItem(cashier2, s.item)])
    approvals.add(describe(d))
    assert.equal(v.ok, true, `vòng ${i}: ${v.message}`)
    if (!d.ok) assert.equal(d.message, HANDLED, `vòng ${i}`)

    // Duyệt cả dòng trước → lần Bỏ thấy đã bỏ, không ghi đè. Duyệt một phần trước → lần Bỏ bỏ nốt phần còn lại.
    const approvedWhole = d.ok && quantity === 5
    assert.equal(v.value.already_applied === true, approvedWhole, `vòng ${i}`)
    assert.deepEqual(await itemRow(s.item), {
      quantity: d.ok && quantity === 2 ? 3 : 5,
      void_type: 'cancelled',
      voided_by: approvedWhole ? fx.users.cashier1 : fx.users.cashier2,
    }, `vòng ${i}`)
    assert.equal((await cutsOf(s.item)).length, d.ok && quantity === 2 ? 1 : 0, `vòng ${i}`)
    assert.deepEqual((await requestsOf(s.item)).map((r) => r.status), ['approved'], `vòng ${i}`)
    assert.equal((await orderRow(s.order)).total_amount, HOTPOT, `vòng ${i}`)
  }
  report('7c duyệt ‖ tự bỏ món', { 'bên duyệt nhận': approvals })
  await assertClean(assert, fx, '7c')
}))

test('7c. dựng xen kẽ: lần Bỏ giữ MÓN → lần duyệt chờ ở món, chưa giữ yêu cầu; và chiều ngược lại', { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, cashier2, staff } = await fx.actors('cashier1', 'cashier2', 'staff')
  const first = await openBillWithRequest(fx, staff, 5)
  await beginHolding(cashier2, 'order_items', first.item)
  const deciding = decide(cashier1, first.request)
  await h.waitBlocked(cashier1)
  // Trigger của lần Bỏ phải ghi YÊU CẦU: lần duyệt mà giữ yêu cầu trước món thì chỗ này là deadlock.
  const voided = await voidItem(cashier2, first.item)
  await endTransaction(cashier2, voided)
  const late = await deciding
  assert.equal(voided.ok, true, voided.message)
  assert.equal(late.message, HANDLED)
  assert.equal((await itemRow(first.item)).voided_by, fx.users.cashier2)
  assert.deepEqual((await requestsOf(first.item)).map((r) => [r.status, r.decided_by]), [['approved', fx.users.cashier2]])

  const second = await openBillWithRequest(fx, staff, 5)
  await cashier1.begin()
  const decided = await decide(cashier1, second.request)
  const voiding = voidItem(cashier2, second.item)
  await h.waitBlocked(cashier2)
  await endTransaction(cashier1, decided)
  const again = await voiding
  assert.equal(decided.ok, true, decided.message)
  assert.equal(again.ok && again.value.already_applied, true, again.message)
  assert.equal((await itemRow(second.item)).voided_by, fx.users.cashier1)
  await assertClean(assert, fx, '7c xen kẽ')
}))

// ---------------------------------------------------------------------------------------------------
// 7d. Xin huỷ đúng lúc duyệt yêu cầu trước; hai nhân viên cùng xin một món.
// ---------------------------------------------------------------------------------------------------
test(`7d. xin tiếp ‖ duyệt yêu cầu trước: tối đa một yêu cầu chờ, không huỷ thừa (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, staff } = await fx.actors('cashier1', 'staff')
  const asks = tally()
  for (let i = 0; i < ITER; i += 1) {
    const quantity = i % 2 ? 5 : 2
    const s = await openBillWithRequest(fx, staff, quantity)
    const [a, d] = await h.race([() => ask(staff, s.item, 1), () => decide(cashier1, s.request)])
    asks.add(describe(a))
    assert.equal(d.ok, true, `vòng ${i}: ${d.message}`)
    const pending = (await requestsOf(s.item)).filter((r) => r.status === 'pending')
    if (!a.ok) {
      assert.equal(a.message, 'Món đã được Bỏ/Tặng, không xin huỷ được nữa', `vòng ${i}`)
      assert.equal(quantity, 5, `vòng ${i}: chỉ bị từ chối khi cả dòng đã bỏ`)
    }
    if (a.ok && a.value.already) assert.equal(a.value.request_id, s.request, `vòng ${i}`)
    // Xin sau khi yêu cầu trước đã duyệt xong = một yêu cầu MỚI đang chờ; mọi trường hợp khác không còn gì chờ.
    assert.deepEqual(pending.map((r) => [r.id, r.quantity]), a.ok && !a.value.already ? [[a.value.request_id, 1]] : [], `vòng ${i}`)
    assert.equal((await orderRow(s.order)).total_amount, HOTPOT + (5 - quantity) * BEER, `vòng ${i}`)
  }
  report('7d xin tiếp ‖ duyệt', { 'bên xin nhận': asks })
  await assertClean(assert, fx, '7d')
}))

test(`7d. hai nhân viên cùng xin một món: một yêu cầu, bên kia nhận đúng yêu cầu đó (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const waiter1 = await fx.actor('staff', 'nhân viên (máy 1)')
  const waiter2 = await fx.actor('staff', 'nhân viên (máy 2)')
  for (let i = 0; i < ITER; i += 1) {
    const s = await openBill(fx)
    const [a, b] = await h.race([() => ask(waiter1, s.item, 1), () => ask(waiter2, s.item, 2)])
    assert.equal(a.ok && b.ok, true, `vòng ${i}: ${a.message ?? ''} ${b.message ?? ''}`)
    assert.deepEqual([a.value.already, b.value.already].sort(), [false, true], `vòng ${i}`)
    assert.equal(a.value.request_id, b.value.request_id, `vòng ${i}`)
    assert.deepEqual(await requestsOf(s.item),
      [{ id: a.value.request_id, quantity: a.value.already ? 2 : 1, status: 'pending', decided_by: null }], `vòng ${i}`)
    assert.equal((await orderRow(s.order)).total_amount, s.total, `vòng ${i}: mới xin thì tiền chưa đổi`)
  }
  await assertClean(assert, fx, '7d hai nhân viên')
}))

// ---------------------------------------------------------------------------------------------------
// 7e. Thu ngân tự giảm số lượng đúng lúc yêu cầu được duyệt / được gửi. Bia 5, xin huỷ 2.
//     pos_set_order_item_quantity ghi số TUYỆT ĐỐI, nên kết cục tuỳ bên nào tới trước.
// ---------------------------------------------------------------------------------------------------
const CUTS = [
  { to: 3, approveFirst: 3, cutFirst: 3, closes: true }, // giảm đúng số đang xin
  { to: 1, approveFirst: 1, cutFirst: 1, closes: true }, // giảm nhiều hơn
  { to: 4, approveFirst: 4, cutFirst: 2, closes: false }, // giảm ít hơn: yêu cầu vẫn chờ, duyệt sau vẫn trừ
]

test(`7e. duyệt ‖ thu ngân tự giảm số lượng: không huỷ hai lần cho một yêu cầu (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, cashier2, staff } = await fx.actors('cashier1', 'cashier2', 'staff')
  const approvals = tally()
  for (let i = 0; i < ITER; i += 1) {
    const cut = CUTS[i % CUTS.length]
    const s = await openBillWithRequest(fx, staff, 2)
    const [d, q] = await h.race([() => decide(cashier1, s.request), () => setQuantity(cashier2, s.item, cut.to)])
    approvals.add(`giảm còn ${cut.to}: ${describe(d)}`)
    assert.equal(q.ok, true, `vòng ${i}: ${q.message}`)

    const { quantity, void_type } = await itemRow(s.item)
    const changes = await cutsOf(s.item)
    assert.equal(void_type, null)
    if (d.ok) {
      assert.ok([cut.approveFirst, ...(cut.closes ? [] : [cut.cutFirst])].includes(quantity), `vòng ${i}: còn ${quantity}`)
      assert.equal(changes.filter((c) => c.old_quantity - c.new_quantity === 2).length >= 1, true, `vòng ${i}: phần duyệt phải có dấu vết`)
    } else {
      assert.equal(d.message, HANDLED, `vòng ${i}`)
      assert.equal(cut.closes, true, `vòng ${i}: giảm ít hơn số xin thì yêu cầu phải còn chờ`)
      assert.equal(quantity, cut.cutFirst, `vòng ${i}`)
      assert.equal(changes.length, 1, `vòng ${i}: chỉ một lần giảm`)
    }
    assert.ok(5 - quantity <= 2 + (5 - cut.to), `vòng ${i}: giảm quá một yêu cầu cộng phần thu ngân gõ`)
    assert.deepEqual((await requestsOf(s.item)).map((r) => r.status), ['approved'], `vòng ${i}`)
    assert.equal((await orderRow(s.order)).total_amount, HOTPOT + quantity * BEER, `vòng ${i}`)
  }
  report('7e duyệt ‖ tự giảm số lượng', { 'bên duyệt nhận': approvals })
  await assertClean(assert, fx, '7e')
}))

test('7e. dựng xen kẽ: lần giảm chưa commit → lần duyệt chờ; giảm đủ số thì duyệt bị từ chối, giảm ít hơn thì duyệt được', { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, cashier2, staff } = await fx.actors('cashier1', 'cashier2', 'staff')
  for (const cut of CUTS) {
    const s = await openBillWithRequest(fx, staff, 2)
    await cashier2.begin()
    const lowered = await setQuantity(cashier2, s.item, cut.to)
    const deciding = decide(cashier1, s.request)
    await h.waitBlocked(cashier1)
    await endTransaction(cashier2, lowered)
    const decided = await deciding
    assert.equal(lowered.ok, true, lowered.message)
    if (cut.closes) assert.equal(decided.message, HANDLED, `giảm còn ${cut.to}`)
    else assert.equal(decided.ok, true, decided.message)
    assert.equal((await itemRow(s.item)).quantity, cut.cutFirst, `giảm còn ${cut.to}`)
  }
  await assertClean(assert, fx, '7e xen kẽ')
}))

test(`7e. xin huỷ ‖ thu ngân tự giảm số lượng: xin trước thì đóng theo, xin sau thì là yêu cầu mới (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
  const { cashier1, staff } = await fx.actors('cashier1', 'staff')
  const results = tally()
  for (let i = 0; i < ITER; i += 1) {
    const s = await openBill(fx)
    const [a, q] = await h.race([() => ask(staff, s.item, 2), () => setQuantity(cashier1, s.item, 3)])
    assert.equal(a.ok && q.ok, true, `vòng ${i}: ${a.message ?? ''} ${q.message ?? ''}`)
    const requests = await requestsOf(s.item)
    assert.equal(requests.length, 1, `vòng ${i}`)
    assert.ok(['approved', 'pending'].includes(requests[0].status), `vòng ${i}: ${requests[0].status}`)
    results.add(requests[0].status)
    assert.equal((await itemRow(s.item)).quantity, 3, `vòng ${i}`)
  }
  report('7e xin huỷ ‖ tự giảm', { 'yêu cầu kết thúc ở': results })
  await assertClean(assert, fx, '7e xin huỷ')
}))

// ---------------------------------------------------------------------------------------------------
// 7f. Xin huỷ / duyệt đúng lúc máy khác nhập mâm hoặc chuyển bàn.
// ---------------------------------------------------------------------------------------------------
const VOID_STEPS = {
  'xin huỷ': {
    open: (fx) => openBill(fx),
    run: (actors, s) => ask(actors.staff, s.item, 2),
    actor: 'staff',
    done: { quantity: 5, status: 'pending' },
    undone: null,
  },
  'duyệt huỷ': {
    open: (fx, actors) => openBillWithRequest(fx, actors.staff, 2),
    run: (actors, s) => decide(actors.cashier2, s.request),
    actor: 'cashier2',
    done: { quantity: 3, status: 'approved' },
    undone: 'pending',
  },
}

/** Bước xin / duyệt đã thành công: đúng một yêu cầu, đúng số lượng, đơn nằm ở `session` với đúng tổng. */
async function assertDone(step, s, session, label) {
  assert.equal((await itemRow(s.item)).quantity, step.done.quantity, label)
  assert.deepEqual((await requestsOf(s.item)).map((r) => r.status), [step.done.status], label)
  assert.deepEqual(await orderRow(s.order),
    { session_id: session, total_amount: HOTPOT + step.done.quantity * BEER }, label)
}

/** Bị báo "Bill vừa thay đổi": chưa ghi gì, và làm lại (như câu báo bảo) thì được. */
async function assertRefusedThenRetry(step, actors, s, outcome, label) {
  assert.equal(outcome.message, BILL_CHANGED, label)
  assert.equal((await itemRow(s.item)).quantity, 5, label)
  assert.deepEqual((await requestsOf(s.item)).map((r) => r.status), step.undone ? [step.undone] : [], label)
  const retry = await step.run(actors, s)
  assert.equal(retry.ok, true, `${label}, làm lại: ${retry.message}`)
}

for (const [name, step] of Object.entries(VOID_STEPS)) {
  test(`7f. ${name} ‖ nhập mâm: không deadlock, chỉ có thể bị báo tải lại (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
    const actors = await fx.actors('cashier1', 'cashier2', 'staff')
    const results = tally()
    for (let i = 0; i < ITER; i += 1) {
      const s = await step.open(fx, actors)
      const other = await fx.openSession()
      // Vòng chẵn: bàn có món thử bị nhập đi. Vòng lẻ: bàn khác nhập vào nó.
      const [source, target] = i % 2 ? [other.session, s.session] : [s.session, other.session]
      const [m, v] = await h.race([() => merge(actors.cashier1, source, target), () => step.run(actors, s)], 4)
      results.add(describe(v))
      assert.equal(m.ok, true, `vòng ${i}: ${m.message}`)
      if (!v.ok) {
        assert.equal(source, s.session, `vòng ${i}: đơn không đổi mâm thì không được từ chối`)
        await assertRefusedThenRetry(step, actors, s, v, `vòng ${i}`)
      }
      await assertDone(step, s, target, `vòng ${i}`)
    }
    report(`7f ${name} ‖ nhập mâm`, { [`bên ${name} nhận`]: results })
    await assertClean(assert, fx, `7f ${name} ‖ nhập mâm`)
  }))

  test(`7f. ${name} ‖ chuyển bàn: cả hai cùng xong (${ITER} vòng)`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
    const actors = await fx.actors('cashier1', 'cashier2', 'staff')
    for (let i = 0; i < ITER; i += 1) {
      const s = await step.open(fx, actors)
      const to = await fx.newTable()
      const [m, v] = await h.race([() => move(actors.cashier1, s.session, s.table, to), () => step.run(actors, s)], 4)
      // Chuyển bàn giữ nguyên phiên, nên không bên nào được từ chối.
      assert.equal(m.ok && v.ok, true, `vòng ${i}: ${m.message ?? ''} ${v.message ?? ''}`)
      await assertDone(step, s, s.session, `vòng ${i}`)
      assert.equal((await h.one('SELECT table_id FROM orders WHERE id = $1', [s.order])).table_id, to, `vòng ${i}`)
    }
    await assertClean(assert, fx, `7f ${name} ‖ chuyển bàn`)
  }))

  test(`7f. dựng xen kẽ: nhập mâm / chuyển bàn giữ PHIÊN, ${name} giữ MÓN rồi chờ phiên → không deadlock`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
    const actors = await fx.actors('cashier1', 'cashier2', 'staff')
    for (const kind of ['nhập mâm', 'chuyển bàn']) {
      const s = await step.open(fx, actors)
      const other = await fx.openSession()
      const to = await fx.newTable()
      await beginHolding(actors.cashier1, 'table_sessions', s.session)
      const pending = step.run(actors, s)
      await h.waitBlocked(actors[step.actor])
      // Cả hai còn phải ghi ĐƠN: bên kia mà giữ đơn trước phiên thì chỗ này là deadlock.
      const moved = kind === 'nhập mâm'
        ? await merge(actors.cashier1, s.session, other.session)
        : await move(actors.cashier1, s.session, s.table, to)
      await endTransaction(actors.cashier1, moved)
      const outcome = await pending
      assert.equal(moved.ok, true, `${kind}: ${moved.message}`)
      if (kind === 'nhập mâm') await assertRefusedThenRetry(step, actors, s, outcome, kind)
      else assert.equal(outcome.ok, true, `${kind}: ${outcome.message}`)
      await assertDone(step, s, kind === 'nhập mâm' ? other.session : s.session, kind)
    }
    await assertClean(assert, fx, `7f xen kẽ ${name}`)
  }))

  test(`7f. dựng xen kẽ: ${name} chưa commit → nhập mâm chờ rồi mang theo đúng yêu cầu và tổng tiền`, { skip: SKIP }, () => h.withStore({}, async (fx) => {
    const actors = await fx.actors('cashier1', 'cashier2', 'staff')
    const actor = actors[step.actor]
    const s = await step.open(fx, actors)
    const other = await fx.openSession()
    await actor.begin()
    const outcome = await step.run(actors, s)
    const merging = merge(actors.cashier1, s.session, other.session)
    await h.waitBlocked(actors.cashier1)
    await endTransaction(actor, outcome)
    const merged = await merging
    assert.equal(outcome.ok, true, outcome.message)
    assert.equal(merged.ok, true, merged.message)
    await assertDone(step, s, other.session, name)
    await assertClean(assert, fx, `7f xen kẽ ngược ${name}`)
  }))
}
