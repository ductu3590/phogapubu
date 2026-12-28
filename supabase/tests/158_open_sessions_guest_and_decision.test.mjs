// 158 — POS biết khách của bàn đã nhận từ đặt bàn (tên, số khách) và ai duyệt / từ chối từng lượt gọi, lúc nào.
// Nạp THẬT: mig 156, 157, 158 và bản chụp prod list_open_table_sessions (prod-defs/157). Phần còn lại là bảng, hàm giả.
import { test, before, after } from 'node:test'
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
const owner = id(3), manager = id(4), cashier = id(5), staff = id(6), otherOwner = id(7), superadmin = id(8), stranger = id(9)
const table = id(20), session = id(21)
const staffOrder = id(30), customerOrder = id(31), rejectedOrder = id(32), item = id(40), walkIn = id(22)

const file = async (path) => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
const migration = (name) => file(`../migrations/${name}`)
const value = async (text, args) => (await db.query(text, args)).rows[0].value
const listSessions = () => value('SELECT list_open_table_sessions($1) AS value', [store])
const definition = () => value("SELECT pg_get_functiondef('public.list_open_table_sessions(uuid)'::regprocedure) AS value")

async function asUser(user, run) {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user])
  await db.exec('SET ROLE authenticated')
  try {
    return await run()
  } finally {
    await db.exec('RESET ROLE')
  }
}

let listBefore

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    CREATE TABLE mevo_operators(user_id uuid PRIMARY KEY, store_id uuid, role text NOT NULL, is_active boolean NOT NULL DEFAULT true, display_name text);
    CREATE TABLE tables(id uuid PRIMARY KEY, table_number text NOT NULL);
    CREATE TABLE table_sessions(
      id uuid PRIMARY KEY, store_id uuid NOT NULL, table_id uuid, is_open_ordering boolean, status text NOT NULL,
      close_reason text, opened_at timestamptz, opened_by text, last_activity_at timestamptz,
      host_zalo_user_id text, host_device_id text, bill_discount_type text, bill_discount_value integer);
    CREATE TABLE session_tables(session_id uuid, table_id uuid, is_open boolean NOT NULL DEFAULT true);
    CREATE TABLE orders(
      id uuid PRIMARY KEY, store_id uuid NOT NULL, session_id uuid, status text NOT NULL, order_source text NOT NULL,
      total_amount integer NOT NULL, created_at timestamptz NOT NULL, payment_received_at timestamptz,
      rejected_at timestamptz, rejection_reason_code text, rejection_reason_note text, created_by uuid,
      confirmed_at timestamptz, confirmed_by uuid, rejected_by uuid);
    CREATE TABLE reservations(id uuid PRIMARY KEY, session_id uuid, customer_name text NOT NULL, party_size integer NOT NULL, arrived_at timestamptz);
    CREATE TABLE order_items(
      id uuid PRIMARY KEY, order_id uuid NOT NULL, item_name text, quantity integer, item_price integer,
      selected_toppings jsonb, void_type text, void_reason text, voided_at timestamptz);
    CREATE TABLE order_item_quantity_changes(order_item_id uuid, old_quantity integer, new_quantity integer, reason text, changed_at timestamptz);

    CREATE FUNCTION is_store_scoped_operator(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS(SELECT 1 FROM mevo_operators WHERE user_id=auth.uid() AND is_active AND (role='mevo_superadmin' OR store_id=p)) $$;
    CREATE FUNCTION expire_stale_table_sessions(p uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
    CREATE FUNCTION store_workflow_snapshot(p uuid) RETURNS jsonb LANGUAGE sql AS $$
      SELECT '{"kitchen_release_policy":"pos_confirmation","staff_order_release_policy":"automatic"}'::jsonb $$;

    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;

    INSERT INTO mevo_operators(user_id,store_id,role) VALUES
      ('${owner}','${store}','store_owner'),('${manager}','${store}','store_manager'),('${cashier}','${store}','store_cashier'),
      ('${staff}','${store}','store_staff'),('${otherOwner}','${otherStore}','store_owner'),('${superadmin}',NULL,'mevo_superadmin');
    UPDATE mevo_operators SET display_name='Lan' WHERE user_id='${staff}';
    INSERT INTO tables VALUES('${table}','Bàn 2');
    INSERT INTO table_sessions(id,store_id,table_id,status,opened_at,last_activity_at)
      VALUES('${session}','${store}','${table}','open','2026-12-27 10:00+07','2026-12-27 10:30+07');
    INSERT INTO session_tables VALUES('${session}','${table}',true);
    INSERT INTO orders(id,store_id,session_id,status,order_source,total_amount,created_at,created_by) VALUES
      ('${staffOrder}','${store}','${session}','confirmed','staff',40000,'2026-12-27 10:05+07','${staff}'),
      ('${customerOrder}','${store}','${session}','pending','customer_zalo',20000,'2026-12-27 10:10+07',NULL);
    INSERT INTO orders(id,store_id,session_id,status,order_source,total_amount,created_at,created_by,rejected_at,rejection_reason_code) VALUES
      ('${rejectedOrder}','${store}','${session}','cancelled','staff',20000,'2026-12-27 10:15+07','${cashier}','2026-12-27 10:16+07','out_of_stock');
    UPDATE orders SET confirmed_at='2026-12-27 10:07+07', confirmed_by='${cashier}' WHERE id='${staffOrder}';
    UPDATE orders SET rejected_by='${owner}' WHERE id='${rejectedOrder}';
    INSERT INTO table_sessions(id,store_id,table_id,status,opened_at,last_activity_at)
      VALUES('${walkIn}','${store}','${table}','open','2026-12-27 11:00+07','2026-12-27 11:00+07');
    INSERT INTO order_items(id,order_id,item_name,quantity,item_price,selected_toppings)
      VALUES('${item}','${staffOrder}','Bia',2,20000,'[]');
  `)

  await db.exec(await file('prod-defs/157/list_open_table_sessions.sql'))
  await db.exec(await migration('156_order_caller_name.sql'))
  await db.exec(await migration('157_open_sessions_created_by_name.sql'))
  listBefore = await asUser(cashier, listSessions)
  await db.exec(await migration('158_open_sessions_guest_and_decision.sql'))
})

after(async () => db.close())

const seat = (n, sessionId, name, size, at) =>
  db.query('INSERT INTO reservations VALUES($1,$2,$3,$4,$5)', [id(n), sessionId, name, size, at])

test('bàn khách vãng lai: guest_name, party_size là null; phần cũ giữ nguyên từng trường', async () => {
  const list = await asUser(cashier, listSessions)
  assert.equal(list.length, 2)
  for (const s of list) {
    assert.ok('guest_name' in s && 'party_size' in s)
    assert.equal(s.guest_name, null)
    assert.equal(s.party_size, null)
    delete s.guest_name
    delete s.party_size
    for (const o of [...s.orders, ...s.rejected_orders]) {
      delete o.confirmed_at
      delete o.confirmed_by_name
      delete o.rejected_by_name
    }
  }
  assert.deepEqual(list, listBefore)
})

test('khách đặt đã đến: đúng phiên đó có tên và số khách, dù chưa gọi món', async () => {
  await seat(50, walkIn, 'Anh Long', 6, '2026-12-27 11:00+07')
  await seat(51, null, 'Chưa đến', 9, null)
  const list = await asUser(cashier, listSessions)
  const by = Object.fromEntries(list.map((s) => [s.session_id, [s.guest_name, s.party_size, s.order_count]]))
  assert.deepEqual(by[walkIn], ['Anh Long', 6, 0])
  assert.deepEqual(by[session], [null, null, 2])
})

test('hai đặt bàn cùng một phiên: tên người đến trước, cộng số khách, không nhân đôi phiên', async () => {
  await seat(52, walkIn, 'Chị Hoa', 4, '2026-12-27 11:05+07')
  const list = await asUser(cashier, listSessions)
  assert.equal(list.length, 2)
  const s = list.find((x) => x.session_id === walkIn)
  assert.deepEqual([s.guest_name, s.party_size], ['Anh Long', 10])
})

test('lượt đã duyệt có giờ + người duyệt; lượt chờ thì trống; lượt từ chối có người từ chối', async () => {
  const bill = (await asUser(cashier, listSessions)).find((s) => s.session_id === session)
  const approved = bill.orders.find((o) => o.id === staffOrder)
  assert.equal(new Date(approved.confirmed_at).toISOString(), '2026-12-27T03:07:00.000Z')
  assert.equal(approved.confirmed_by_name, 'Thu ngân')
  const waiting = bill.orders.find((o) => o.id === customerOrder)
  assert.deepEqual([waiting.confirmed_at, waiting.confirmed_by_name], [null, null])
  assert.equal(bill.rejected_orders[0].rejected_by_name, 'Chủ quán')
})

test('người quán khác vẫn bị từ chối', async () => {
  await assert.rejects(asUser(otherOwner, listSessions), /Không có quyền/)
})

test('chạy 158 lần hai thì lỗi và hàm không đổi', async () => {
  const patched = await definition()
  await assert.rejects(db.exec(await migration('158_open_sessions_guest_and_decision.sql')), /mig 158/)
  assert.equal(await definition(), patched)
})
