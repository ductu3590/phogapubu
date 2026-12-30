// 153 — POS chọn / sửa / bỏ món cho đặt bàn chưa đến. Nạp định nghĩa THẬT: mig 066, 067, 069, 071;
// add_order_line (046 + bản vá 115), recompute_order_total + release (bản chụp 103b), arrive (055), quyền (093).
import { test, before, beforeEach, afterEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const pgliteModule = process.env.PGLITE_MODULE
  ? (process.env.PGLITE_MODULE.startsWith('file:') ? process.env.PGLITE_MODULE : pathToFileURL(process.env.PGLITE_MODULE).href)
  : '@electric-sql/pglite'
const { PGlite } = await import(pgliteModule)
const db = new PGlite()

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const store = id(1), otherStore = id(2)
const owner = id(3), cashier = id(4), staff = id(5), otherOwner = id(6)
const reservation = id(7), table = id(8)
const hotpot = id(9), beer = id(10), size = id(11), topping = id(12)
const token = 'a'.repeat(64)

const sql = async (name) => (await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
// Cắt đúng một định nghĩa hàm khỏi file migration (file còn nhiều thứ không dựng được trong fixture).
function fn(source, name, end) {
  const start = source.search(new RegExp(`CREATE OR REPLACE FUNCTION (public\\.)?${name.replace('.', '\\.')}\\(`))
  assert.ok(start >= 0, `không thấy hàm ${name}`)
  const stop = source.indexOf(end, start)
  assert.ok(stop > start, `không thấy điểm kết của ${name}`)
  return source.slice(start, stop + end.length)
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    CREATE TABLE stores(id uuid PRIMARY KEY, payment_timing text NOT NULL DEFAULT 'postpay', payment_methods text[] NOT NULL DEFAULT ARRAY['cash']);
    CREATE TABLE store_workflow_settings(store_id uuid PRIMARY KEY, reservation_preorder_enabled boolean NOT NULL DEFAULT true);
    CREATE TABLE mevo_operators(user_id uuid PRIMARY KEY, store_id uuid, role text, is_active boolean NOT NULL DEFAULT true);
    CREATE TABLE tables(id uuid PRIMARY KEY, store_id uuid NOT NULL, table_number text NOT NULL);
    CREATE TABLE table_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), store_id uuid NOT NULL, table_id uuid, opened_by text, is_open_ordering boolean);
    CREATE TABLE session_tables(session_id uuid, table_id uuid, is_open boolean NOT NULL DEFAULT true);
    CREATE TABLE reservations(
      id uuid PRIMARY KEY, store_id uuid NOT NULL, customer_name text, customer_phone text, party_size integer,
      customer_token_hash text, status text NOT NULL, arrival_at timestamptz NOT NULL,
      reservation_preorder_edit_cutoff_minutes integer NOT NULL DEFAULT 30,
      session_id uuid, arrived_at timestamptz, arrived_by uuid, updated_at timestamptz, UNIQUE(id, store_id));
    CREATE TABLE reservation_tables(reservation_id uuid, table_id uuid, store_id uuid, released_at timestamptz);
    CREATE TABLE orders(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), store_id uuid NOT NULL, table_id uuid, session_id uuid,
      order_type text NOT NULL DEFAULT 'dine_in', order_source text NOT NULL DEFAULT 'customer_zalo',
      status text NOT NULL DEFAULT 'pending', total_amount integer NOT NULL DEFAULT 0, payment_amount integer,
      payment_method text, payment_instrument text, client_request_id uuid, created_by uuid, note text,
      confirmed_at timestamptz, confirmed_by uuid,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE(store_id, client_request_id));
    CREATE TABLE menu_items(id uuid PRIMARY KEY, store_id uuid NOT NULL, name text NOT NULL, price integer NOT NULL, is_available boolean NOT NULL DEFAULT true);
    CREATE TABLE menu_item_variants(id uuid PRIMARY KEY, menu_item_id uuid NOT NULL, name text NOT NULL, price integer NOT NULL, is_available boolean NOT NULL DEFAULT true);
    CREATE TABLE toppings(id uuid PRIMARY KEY, store_id uuid NOT NULL, name text NOT NULL, price integer NOT NULL, sort_order integer NOT NULL DEFAULT 0, is_available boolean NOT NULL DEFAULT true);
    CREATE TABLE menu_item_toppings(menu_item_id uuid, topping_id uuid);
    CREATE TABLE order_items(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      menu_item_id uuid NOT NULL, item_name text NOT NULL, item_price integer NOT NULL, quantity integer NOT NULL, note text,
      selected_toppings jsonb NOT NULL DEFAULT '[]'::jsonb, variant_id uuid, variant_name text,
      item_original_price integer, menu_discount_id uuid, void_type text);

    CREATE FUNCTION is_store_owner_of(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS(SELECT 1 FROM mevo_operators WHERE user_id=auth.uid() AND store_id=p AND role='store_owner' AND is_active) $$;
    CREATE FUNCTION menu_item_discounted_price(p_item uuid, p_price integer) RETURNS TABLE(discount_id uuid, discounted_price integer)
      LANGUAGE sql AS $$ SELECT NULL::uuid, p_price $$;
    CREATE FUNCTION reservation_customer_token_hash(p text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT p $$;
    CREATE FUNCTION reservation_operator_actor_kind(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'owner'::text $$;
    CREATE FUNCTION lock_table_for_session(p uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
    CREATE FUNCTION open_session_id_for_table(p uuid) RETURNS uuid LANGUAGE sql AS $$ SELECT NULL::uuid $$;
    CREATE FUNCTION reservation_public_json(p reservations) RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('id', p.id, 'status', p.status) $$;
    CREATE FUNCTION reservation_active_table_summary(p uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
    CREATE FUNCTION append_reservation_event(uuid,uuid,uuid,text,text,jsonb,jsonb,text) RETURNS void LANGUAGE sql AS $$ SELECT $$;

    ALTER TABLE orders ENABLE ROW LEVEL SECURITY; ALTER TABLE order_items ENABLE ROW LEVEL SECURITY;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;

    INSERT INTO auth.users VALUES('${owner}'),('${cashier}'),('${staff}'),('${otherOwner}');
    INSERT INTO stores(id) VALUES('${store}'),('${otherStore}');
    INSERT INTO store_workflow_settings(store_id) VALUES('${store}');
    INSERT INTO mevo_operators VALUES('${owner}','${store}','store_owner',true),('${cashier}','${store}','store_cashier',true),
      ('${staff}','${store}','store_staff',true),('${otherOwner}','${otherStore}','store_owner',true);
    INSERT INTO tables VALUES('${table}','${store}','Bàn 2');
    INSERT INTO menu_items(id,store_id,name,price) VALUES('${hotpot}','${store}','Lẩu gà',120000),('${beer}','${store}','Bia',20000);
    INSERT INTO menu_item_variants(id,menu_item_id,name,price) VALUES('${size}','${hotpot}','Nồi to',200000);
    INSERT INTO toppings(id,store_id,name,price) VALUES('${topping}','${store}','Thêm nấm',30000);
    INSERT INTO menu_item_toppings VALUES('${hotpot}','${topping}');
  `)

  for (const name of ['066_reservation_preorders.sql', '067_reservation_preorder_lifecycle.sql',
    '069_reservation_preorder_release.sql', '071_reservation_preorder_lock_on_submit.sql']) {
    await db.exec(await sql(name))
  }
  const baseline = await sql('103b_baseline_prod_drift.sql')
  await db.exec(fn(await sql('093_store_cashier_role.sql'), 'is_store_pos_operator', '$function$;'))
  await db.exec(fn(await sql('046_pos_bill_edit.sql'), 'add_order_line', '\n$$;'))
  // Bản vá add_order_line của 115 (giá lựa chọn tuyệt đối + giảm giá món).
  const m115 = await sql('115_menu_discounts.sql')
  const patcher = fn(await sql('093_store_cashier_role.sql'), 'pg_temp.mevo_patch', '$patch$;')
  const patches = m115.slice(m115.indexOf('-- ---------- add_order_line'), m115.indexOf('-- add_order_line vẫn là hàm nội bộ'))
  await db.exec(patcher + patches)
  await db.exec(fn(baseline, 'recompute_order_total', '$function$\n;'))
  await db.exec(fn(baseline, 'release_reservation_preorder', '$function$\n;'))
  await db.exec(fn(await sql('055_reservation_arrival.sql'), 'arrive_reservation', '\n$$;'))
  await db.exec(await sql('153_pos_reservation_preorder.sql'))
  await db.exec(await sql('154_preorder_adjustment_once_per_revision.sql'))
  await db.exec(await sql('155_customer_preorders_hide_dropped.sql'))
  await db.exec(fn(await sql('072_reservation_preorder_assigned_tables.sql'), 'reservation_preorder_table_numbers', '\n$$;'))
  await db.exec(await sql('173_preorder_slip_assigned_tables.sql'))
})

beforeEach(async () => {
  await db.exec('BEGIN')
  await db.query(
    `INSERT INTO reservations(id,store_id,customer_name,customer_phone,party_size,customer_token_hash,status,arrival_at)
     VALUES($1,$2,'Nguyễn Văn A','0900000000',6,$3,'confirmed',now()+interval '2 hours')`, [reservation, store, token])
  await db.query('INSERT INTO reservation_tables VALUES($1,$2,$3,NULL)', [reservation, table, store])
})
afterEach(async () => { await db.exec('ROLLBACK'); await db.exec('RESET ROLE') })
after(async () => db.close())

// ----- tiện ích -----
async function login(user) {
  await db.exec('RESET ROLE')
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [user])
  await db.exec('SET LOCAL ROLE authenticated')
}
async function asAdmin(text, args) {
  await db.exec('RESET ROLE')
  return (await db.query(text, args)).rows
}
async function reject(run, expected) {
  await db.exec('SAVEPOINT expected_error')
  await assert.rejects(run, expected)
  await db.exec('ROLLBACK TO SAVEPOINT expected_error')
}
const value = async (text, args) => (await db.query(text, args)).rows[0].value
const lines = (beerQty = 2) => [{ menu_item_id: beer, quantity: beerQty, variant_id: null, topping_ids: [], note: null }]
async function save({ user = cashier, items = lines(), note = null, revision = 0, request = id(100), booking = reservation } = {}) {
  await login(user)
  return value('SELECT pos_save_reservation_preorder($1,$2::jsonb,$3,$4,$5) AS value',
    [booking, items === null ? null : JSON.stringify(items), note, revision, request])
}
async function cancel(orderId, { user = cashier, revision = 1, request = id(200) } = {}) {
  await login(user)
  return value('SELECT pos_cancel_reservation_preorder($1,$2,$3) AS value', [orderId, revision, request])
}
async function customerSubmit(request = id(300)) {
  await db.exec('RESET ROLE'); await db.exec('SET LOCAL ROLE anon')
  return value('SELECT submit_reservation_preorder($1,$2,$3,$4::jsonb,$5) AS value', [reservation, token, request, JSON.stringify(lines(1)), null])
}
const orderRow = async (orderId) => (await asAdmin('SELECT * FROM orders WHERE id=$1', [orderId]))[0]
const itemRows = (orderId) => asAdmin('SELECT item_name,item_price,quantity FROM order_items WHERE order_id=$1 ORDER BY item_name', [orderId])
const printJob = (orderId) => asAdmin(
  "INSERT INTO reservation_preorder_print_jobs(order_id,store_id,revision,kind,snapshot) VALUES($1,$2,1,'original','{}')", [orderId, store])

// ----- tạo / sửa -----
test('thu ngân tạo món: đơn đặt trước chưa có bàn, revision 1 do owner ghi, giá lấy từ menu', async () => {
  const items = [{ menu_item_id: hotpot, quantity: 1, variant_id: size, topping_ids: [topping], note: 'ít cay' }, ...lines(2)]
  const out = await save({ items, note: '  sinh nhật  ' })
  assert.deepEqual(out, { ok: true, already: false, order_id: out.order_id, revision: 1, released_revision: 0, total_amount: 270000 })
  const o = await orderRow(out.order_id)
  assert.equal(o.order_source, 'reservation_preorder'); assert.equal(o.status, 'pending')
  assert.equal(o.session_id, null); assert.equal(o.table_id, null)
  assert.equal(o.created_by, cashier); assert.equal(o.note, 'sinh nhật'); assert.equal(o.total_amount, 270000)
  const rev = await asAdmin('SELECT actor_kind,revision FROM reservation_preorder_revisions WHERE order_id=$1', [out.order_id])
  assert.deepEqual(rev, [{ actor_kind: 'owner', revision: 1 }])
})

test('chủ quán sửa: toàn bộ món được thay, revision +1; quá giờ hẹn và quá hạn sửa của khách vẫn sửa được', async () => {
  const first = await save()
  await asAdmin("UPDATE reservations SET arrival_at=now()-interval '1 hour' WHERE id=$1", [reservation])
  const second = await save({ user: owner, items: lines(5), revision: 1, request: id(101) })
  assert.equal(second.order_id, first.order_id); assert.equal(second.revision, 2); assert.equal(second.total_amount, 100000)
  assert.deepEqual(await itemRows(first.order_id), [{ item_name: 'Bia', item_price: 20000, quantity: 5 }])
})

test('không đòi bật đặt món trước hay tiền mặt (hai cờ đó chỉ dành cho khách tự đặt)', async () => {
  await asAdmin("UPDATE stores SET payment_methods=ARRAY['bank'] WHERE id=$1", [store])
  await asAdmin('UPDATE store_workflow_settings SET reservation_preorder_enabled=false WHERE store_id=$1', [store])
  assert.equal((await save()).ok, true)
})

test('lệch revision bị chặn, kể cả khi truyền 0 mà người khác đã tạo đơn', async () => {
  await reject(() => save({ revision: 1 }), /vừa được thay đổi/)
  await save()
  await reject(() => save({ user: owner, revision: 0, request: id(101) }), /vừa được thay đổi/)
  await reject(() => save({ revision: 2, request: id(102) }), /vừa được thay đổi/)
})

test('gửi lại cùng mã + cùng nội dung trả kết quả cũ (kể cả sau khi khách đến); khác nội dung thì lỗi', async () => {
  const first = await save()
  const second = await save({ items: lines(3), revision: 1, request: id(101) })
  const replay = await save()
  assert.deepEqual(replay, { ...first, already: true })
  await reject(() => save({ items: lines(9) }), /nội dung khác/)
  await reject(() => save({ note: 'khác' }), /nội dung khác/)
  await reject(() => save({ revision: 1 }), /nội dung khác/)
  await asAdmin("UPDATE reservations SET status='arrived' WHERE id=$1", [reservation])
  assert.deepEqual(await save({ items: lines(3), revision: 1, request: id(101) }), { ...second, already: true })
  const n = await asAdmin('SELECT count(*)::int AS n FROM reservation_preorder_revisions')
  assert.equal(n[0].n, 2)
})

test('p_items rỗng / null / số lượng sai không làm mất món cũ', async () => {
  const first = await save()
  await reject(() => save({ items: null, revision: 1, request: id(101) }), /Cần từ 1 đến 100 món/)
  await reject(() => save({ items: [], revision: 1, request: id(102) }), /Cần từ 1 đến 100 món/)
  await reject(() => save({ items: lines(100), revision: 1, request: id(103) }), /Số lượng mỗi món/)
  assert.equal((await itemRows(first.order_id)).length, 1)
})

test('món / lựa chọn / topping hết hàng: cả lần lưu quay lui, món cũ còn nguyên', async () => {
  const first = await save()
  await asAdmin('UPDATE menu_items SET is_available=false WHERE id=$1', [hotpot])
  const bad = [...lines(1), { menu_item_id: hotpot, quantity: 1, variant_id: size, topping_ids: [] }]
  await reject(() => save({ items: bad, revision: 1, request: id(101) }), /không còn phục vụ/)
  await asAdmin('UPDATE menu_items SET is_available=true WHERE id=$1', [hotpot])
  await asAdmin('UPDATE menu_item_variants SET is_available=false WHERE id=$1', [size])
  await reject(() => save({ items: bad, revision: 1, request: id(102) }), /Phiên bản món không còn phục vụ/)
  await asAdmin('UPDATE menu_item_variants SET is_available=true WHERE id=$1', [size])
  await asAdmin('UPDATE toppings SET is_available=false WHERE id=$1', [topping])
  await reject(() => save({ items: [{ ...bad[1], topping_ids: [topping] }], revision: 1, request: id(103) }), /Topping không hợp lệ/)
  assert.deepEqual(await itemRows(first.order_id), [{ item_name: 'Bia', item_price: 20000, quantity: 2 }])
  assert.equal((await orderRow(first.order_id)).preorder_revision, 1)
})

// ----- khách -----
test('khách gửi rồi POS sửa được; khách vẫn không sửa / huỷ / gửi thêm được', async () => {
  const sent = await customerSubmit()
  const edited = await save({ items: lines(4), revision: 1, request: id(101) })
  assert.equal(edited.order_id, sent.order_id); assert.equal(edited.revision, 2); assert.equal(edited.total_amount, 80000)
  const actors = await asAdmin('SELECT actor_kind FROM reservation_preorder_revisions ORDER BY revision')
  assert.deepEqual(actors.map((r) => r.actor_kind), ['customer', 'owner'])
  await db.exec('SET LOCAL ROLE anon')
  await reject(() => value('SELECT revise_reservation_preorder($1,$2,2,$3,$4::jsonb,NULL) AS value',
    [sent.order_id, token, id(301), JSON.stringify(lines(1))]), /đã khóa ngay sau khi gửi/)
  await reject(() => value('SELECT cancel_reservation_preorder($1,$2,2,$3) AS value', [sent.order_id, token, id(302)]), /đã khóa ngay sau khi gửi/)
  await reject(() => customerSubmit(id(303)), /Món đặt trước đã gửi/)
})

test('POS tạo trước thì khách không gửi đè được', async () => {
  await save()
  await reject(() => customerSubmit(), /Món đặt trước đã gửi/)
})

// ----- chặn -----
for (const [status, message] of [
  ['arrived', /Khách đã đến — thêm món trong bill của bàn/],
  ['pending', /Hãy xác nhận đặt bàn/],
  ['change_requested', /xin đổi lịch/],
  ['cancelled_by_store', /đã kết thúc/],
  ['cancelled_by_customer', /đã kết thúc/],
  ['no_show', /đã kết thúc/],
  ['completed', /đã kết thúc/],
]) {
  test(`đặt bàn ${status}: không lưu, không bỏ món được`, async () => {
    const first = await save()
    await asAdmin('UPDATE reservations SET status=$2 WHERE id=$1', [reservation, status])
    await reject(() => save({ items: lines(3), revision: 1, request: id(101) }), message)
    await reject(() => cancel(first.order_id), status === 'arrived' ? message : /đã xác nhận|vừa được thay đổi/)
  })
}

test('quán trả trước bị chặn cả lưu lẫn bỏ', async () => {
  const first = await save()
  await asAdmin("UPDATE stores SET payment_timing='prepay' WHERE id=$1", [store])
  await reject(() => save({ revision: 1, request: id(101) }), /thu tiền sau/)
  await reject(() => cancel(first.order_id), /thu tiền sau/)
})

test('vai trò: nhân viên phục vụ, chủ quán khác, anon đều bị chặn', async () => {
  const first = await save()
  for (const user of [staff, otherOwner]) {
    await reject(() => save({ user, revision: 1, request: id(101) }), /Không có quyền/)
    await reject(() => cancel(first.order_id, { user }), /Không có quyền/)
  }
  await db.exec('RESET ROLE'); await db.exec('SET LOCAL ROLE anon')
  await reject(() => db.query('SELECT pos_save_reservation_preorder($1,$2::jsonb,NULL,1,$3)',
    [reservation, JSON.stringify(lines()), id(102)]), /permission denied/)
  await reject(() => db.query('SELECT pos_cancel_reservation_preorder($1,1,$2)', [first.order_id, id(103)]), /permission denied/)
})

// ----- bỏ món -----
test('bỏ hết món trước khi in: đơn huỷ, không cần soát hao hụt, gửi lại trả kết quả cũ, chọn lại được', async () => {
  const first = await save()
  await reject(() => cancel(first.order_id, { revision: 2 }), /vừa được thay đổi/)
  assert.deepEqual(await cancel(first.order_id), { ok: true, already: false, waste_review_required: false })
  assert.deepEqual(await cancel(first.order_id), { ok: true, already: true, waste_review_required: false })
  await reject(() => cancel(first.order_id, { revision: 3 }), /nội dung khác/)
  await reject(() => cancel(first.order_id, { request: id(100) }), /nội dung khác/)
  await reject(() => cancel(first.order_id, { request: id(201) }), /vừa được thay đổi/)
  assert.equal((await orderRow(first.order_id)).status, 'cancelled')
  const again = await save({ items: lines(1), request: id(101) })
  assert.notEqual(again.order_id, first.order_id); assert.equal(again.revision, 1)
  // Gửi lại lần lưu của đơn đã bỏ vẫn trả kết quả cũ, không tạo gì thêm.
  assert.deepEqual(await save(), { ...first, already: true })
})

test('bỏ hết món sau khi đã in phiếu: bật waste_review_required', async () => {
  const first = await save()
  await login(owner)
  await value('SELECT release_reservation_preorder($1,1,$2) AS value', [first.order_id, id(400)])
  await printJob(first.order_id)
  assert.deepEqual(await cancel(first.order_id), { ok: true, already: false, waste_review_required: true })
  const o = await orderRow(first.order_id)
  assert.equal(o.status, 'cancelled'); assert.equal(o.waste_review_required, true)
})

// ----- luồng đầy đủ -----
test('POS chọn món -> duyệt -> sửa -> khách đến: đơn vào đúng phiên, đúng bàn, tổng tiền khớp', async () => {
  const first = await save()
  await login(cashier)
  await value('SELECT release_reservation_preorder($1,1,$2) AS value', [first.order_id, id(400)])
  const second = await save({ items: lines(7), revision: 1, request: id(101) })
  assert.equal(second.released_revision, 1); assert.equal(second.revision, 2)
  await login(cashier)
  const arrived = await value('SELECT arrive_reservation($1) AS value', [reservation])
  const o = await orderRow(first.order_id)
  assert.equal(o.session_id, arrived.session_id); assert.equal(o.table_id, table)
  assert.equal(o.status, 'confirmed'); assert.equal(o.total_amount, 140000); assert.equal(second.total_amount, 140000)
  const sum = await asAdmin('SELECT sum(item_price*quantity)::int AS n FROM order_items WHERE order_id=$1', [o.id])
  assert.equal(sum[0].n, 140000)
  await reject(() => save({ revision: 2, request: id(102) }), /thêm món trong bill/)
})

// ----- mig 154: mỗi phiên bản một phiếu -----
// Fixture nạp bản 069 (chỉ chủ quán in được); prod đã mở cho thu ngân từ mig 093.
const askPrint = async (order, revision, kind, request, reason = null) => {
  await login(owner)
  return value('SELECT request_reservation_preorder_print($1,$2,$3,$4,$5) AS value', [order, revision, kind, request, reason])
}
const release = async (order, revision, request) => {
  await login(cashier)
  return value('SELECT release_reservation_preorder($1,$2,$3) AS value', [order, revision, request])
}

test('mig 154: hai máy cùng xin phiếu thì mỗi phiên bản chỉ ra một phiếu; in lại vẫn được khi có lý do', async () => {
  const { order_id: order } = await save()
  await release(order, 1, id(400))
  await askPrint(order, 1, 'original', id(500))
  await reject(() => askPrint(order, 1, 'original', id(501)), /Phiếu gốc đã có/)
  await reject(() => askPrint(order, 1, 'adjustment', id(502)), /đã có phiếu/)
  await save({ items: lines(5), revision: 1, request: id(101) })
  await release(order, 2, id(401))
  // v1 đã in, v2 duyệt xong mà chưa có phiếu: điều chỉnh ra đúng một lần.
  assert.equal((await askPrint(order, 2, 'adjustment', id(503))).already, false)
  assert.equal((await askPrint(order, 2, 'adjustment', id(503))).already, true)
  await reject(() => askPrint(order, 2, 'adjustment', id(504)), /đã có phiếu/)
  assert.equal((await askPrint(order, 2, 'reprint', id(505), 'Kẹt giấy')).snapshot.kind, 'reprint')
})

// ----- mig 173: số bàn trên phiếu -----
test('mig 173: phiếu in trước khi khách đến ghi bàn đã xếp, khách đến rồi thì ghi bàn đang ngồi', async () => {
  const { order_id: order } = await save()
  await release(order, 1, id(500))
  const before = await askPrint(order, 1, 'original', id(501))
  const [assigned] = await asAdmin('SELECT table_number FROM tables WHERE id=$1', [table])
  assert.deepEqual(before.snapshot.table_numbers, [assigned.table_number])
  assert.equal(before.snapshot.reservation.customer_name, 'Nguyễn Văn A')
  assert.equal(before.snapshot.reservation.party_size, 6)

  // Khách ngồi bàn khác bàn đã xếp: phiếu in lại theo bàn thật.
  await asAdmin("INSERT INTO tables VALUES($1,$2,'S99')", [id(502), store])
  await asAdmin('INSERT INTO table_sessions(id,store_id,table_id) VALUES($1,$2,$3)', [id(503), store, id(502)])
  await asAdmin('INSERT INTO session_tables(session_id,table_id) VALUES($1,$2)', [id(503), id(502)])
  await asAdmin('UPDATE orders SET session_id=$1, table_id=$2 WHERE id=$3', [id(503), id(502), order])
  const after = await askPrint(order, 1, 'reprint', id(504), 'mất phiếu')
  assert.deepEqual(after.snapshot.table_numbers, ['S99'])
})

// ----- mig 155: khách không thấy món quán đã bỏ -----
test('mig 155: quán bỏ món rồi chọn lại, khách chỉ thấy món mới; huỷ cả đặt bàn thì vẫn như cũ', async () => {
  const seen = async () => {
    await db.exec('RESET ROLE'); await db.exec('SET LOCAL ROLE anon')
    return value('SELECT get_customer_reservation_preorders($1,$2) AS value', [reservation, token])
  }
  const sent = await customerSubmit()
  assert.deepEqual((await seen()).map((o) => o.order_id), [sent.order_id])
  await cancel(sent.order_id)
  assert.deepEqual(await seen(), [])
  const again = await save({ request: id(101) })
  assert.deepEqual((await seen()).map((o) => o.order_id), [again.order_id])
  await asAdmin("UPDATE reservations SET status='no_show' WHERE id=$1", [reservation])
  assert.deepEqual((await seen()).map((o) => [o.order_id, o.status]), [[again.order_id, 'cancelled']])
})
