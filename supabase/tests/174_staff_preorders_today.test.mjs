// 174 — nhân viên xem khách đặt hôm nay + món đặt trước khi khách CHƯA đến. Dùng hàm THẬT: quyền (029), ngày kinh doanh (111).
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
const store = id(1), otherStore = id(2), staff = id(3), off = id(4), outsider = id(5)
const booking = id(10), order = id(20), t5 = id(30), t6 = id(31)
const sql = async (name) => (await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
function cut(source, from, end) {
  const start = source.indexOf(from)
  assert.ok(start >= 0, `không thấy ${from}`)
  return source.slice(start, source.indexOf(end, start) + end.length)
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    CREATE TABLE mevo_operators(user_id uuid PRIMARY KEY, store_id uuid, role text, is_active boolean NOT NULL DEFAULT true);
    CREATE TABLE store_workflow_settings(store_id uuid PRIMARY KEY, business_day_start time NOT NULL DEFAULT '00:00');
    CREATE TABLE tables(id uuid PRIMARY KEY, store_id uuid NOT NULL, table_number text NOT NULL);
    CREATE TABLE reservations(id uuid PRIMARY KEY, store_id uuid NOT NULL, customer_name text, customer_phone text, party_size integer,
      status text NOT NULL, arrival_at timestamptz NOT NULL, note text, session_id uuid);
    CREATE TABLE reservation_tables(reservation_id uuid, table_id uuid, store_id uuid, released_at timestamptz);
    CREATE TABLE orders(id uuid PRIMARY KEY, store_id uuid NOT NULL, reservation_id uuid, order_source text NOT NULL, status text NOT NULL DEFAULT 'pending',
      preorder_revision integer, total_amount integer, created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE reservation_preorder_revisions(order_id uuid, revision integer, items_snapshot jsonb NOT NULL, note text);
    CREATE TABLE reservation_preorder_print_jobs(order_id uuid, revision integer);
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
    INSERT INTO mevo_operators VALUES ('${staff}','${store}','store_staff',true), ('${off}','${store}','store_staff',false), ('${outsider}','${otherStore}','store_owner',true);
    INSERT INTO store_workflow_settings(store_id) VALUES ('${store}');
    INSERT INTO tables VALUES ('${t5}','${store}','T5'), ('${t6}','${store}','T6');
  `)
  await db.exec(cut(await sql('029_staff_active_toggle.sql'), 'create or replace function is_store_scoped_operator', '$$;'))
  const day = await sql('111_business_day.sql')
  await db.exec(cut(day, 'CREATE FUNCTION public.business_date_of', '$$;'))
  await db.exec(cut(day, 'CREATE FUNCTION public.current_business_date', '$$;'))
  await db.exec(await sql('174_staff_preorders_today.sql'))
})

const items = [{ name: 'Gà đồi nướng', price: 350000, quantity: 2, note: 'ít cay', toppings: [{ id: 'x', name: 'Thêm muối', price: 5000 }] }]
beforeEach(async () => {
  await db.exec('BEGIN')
  await db.query(`INSERT INTO reservations VALUES ($1,$2,'Anh Minh','0900000000',12,'confirmed',now(),'có 3 trẻ em',NULL)`, [booking, store])
  await db.query('INSERT INTO reservation_tables VALUES ($1,$2,$3,NULL),($1,$4,$3,NULL)', [booking, t6, store, t5])
  await db.query(`INSERT INTO orders VALUES ($1,$2,$3,'reservation_preorder','pending',1,705000)`, [order, store, booking])
  await db.query('INSERT INTO reservation_preorder_revisions VALUES ($1,1,$2::jsonb,$3)', [order, JSON.stringify(items), 'bày sẵn'])
})
afterEach(async () => { await db.exec('ROLLBACK'); await db.exec('RESET ROLE') })
after(async () => db.close())

const run = (text, args) => db.query(text, args)
async function list(user = staff, target = store) {
  await db.exec('RESET ROLE')
  await run("SELECT set_config('request.jwt.claim.sub', $1, true)", [user])
  await db.exec('SET LOCAL ROLE authenticated')
  const out = (await run('SELECT list_staff_preorders_today($1) AS v', [target])).rows[0].v
  await db.exec('RESET ROLE')
  return out
}

test('nhân viên thấy khách chưa đến: bàn, món, topping, ghi chú; không có SĐT, không có giá', async () => {
  const [r, ...rest] = await list()
  assert.equal(rest.length, 0)
  assert.deepEqual(r.table_numbers, ['T5', 'T6'])
  assert.deepEqual(r.items, [{ name: 'Gà đồi nướng', quantity: 2, note: 'ít cay', toppings: ['Thêm muối'] }])
  assert.equal(r.note, 'có 3 trẻ em'); assert.equal(r.order_note, 'bày sẵn'); assert.equal(r.party_size, 12)
  const raw = JSON.stringify(r)
  for (const secret of ['0900000000', 'phone', 'price', '350000', '705000', 'total']) assert.ok(!raw.includes(secret), secret)
})

test('trạng thái bếp: chưa in → đã in → sửa sau khi in; món hiện theo bản mới nhất', async () => {
  assert.equal((await list())[0].kitchen, 'waiting')
  await run('INSERT INTO reservation_preorder_print_jobs VALUES ($1,1)', [order])
  assert.equal((await list())[0].kitchen, 'sent')
  await run('UPDATE orders SET preorder_revision=2')
  await run('INSERT INTO reservation_preorder_revisions VALUES ($1,2,$2::jsonb,NULL)', [order, JSON.stringify([{ ...items[0], quantity: 5, toppings: null }])])
  const [r] = await list()
  assert.equal(r.kitchen, 'changed'); assert.equal(r.items[0].quantity, 5); assert.deepEqual(r.items[0].toppings, [])
})

test('khách chưa chọn món hoặc đã bỏ món: vẫn có dòng, kitchen null, không có món', async () => {
  await run("UPDATE orders SET status='cancelled'")
  const [r] = await list()
  assert.equal(r.kitchen, null); assert.deepEqual(r.items, [])
})

test('đã đến, đã huỷ, chưa xác nhận, hoặc ngày khác: không có trong danh sách', async () => {
  for (const change of ["status='arrived'", "status='cancelled_by_store'", "status='pending'", `session_id='${id(99)}'`,
    "arrival_at=now()+interval '1 day'", "arrival_at=now()-interval '1 day'"]) {
    await db.exec('SAVEPOINT s')
    await run(`UPDATE reservations SET ${change}`)
    assert.deepEqual(await list(), [], change)
    await db.exec('ROLLBACK TO SAVEPOINT s')
  }
})

test('ngày theo giờ bắt đầu ngày của quán: khách sau nửa đêm vẫn thuộc ngày hôm trước', async () => {
  // Đặt mốc ngày = ngay sau giờ hiện tại, nên "bây giờ" thuộc ngày kinh doanh trước; khách lúc mốc đó là ngày sau.
  await run("UPDATE store_workflow_settings SET business_day_start=((now() AT TIME ZONE 'Asia/Ho_Chi_Minh') + interval '1 hour')::time")
  assert.equal((await list()).length, 1)
  await run("UPDATE reservations SET arrival_at=now()+interval '2 hours'")
  assert.equal((await list()).length, 0)
})

test('bàn đã nhả không hiện; đặt bàn chưa xếp bàn trả mảng rỗng', async () => {
  await run('UPDATE reservation_tables SET released_at=now()')
  assert.deepEqual((await list())[0].table_numbers, [])
})

test('quyền: nhân viên đã tắt, người quán khác, khách ẩn danh đều bị chặn', async () => {
  for (const [user, target] of [[off, store], [outsider, store], [staff, otherStore]]) {
    await db.exec('SAVEPOINT s')
    await assert.rejects(() => list(user, target), /Không có quyền/)
    await db.exec('ROLLBACK TO SAVEPOINT s')
  }
  await db.exec('SET LOCAL ROLE anon')
  await assert.rejects(() => run('SELECT list_staff_preorders_today($1)', [store]), /permission denied/)
})
