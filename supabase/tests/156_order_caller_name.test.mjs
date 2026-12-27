// 156/157 — tên người gọi từng lượt món. Nạp THẬT: mig 156, 157 và bản chụp prod list_open_table_sessions
// (prod-defs/157). Bảng tối thiểu; expire_stale_table_sessions, store_workflow_snapshot,
// is_store_scoped_operator là hàm giả.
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
const staffOrder = id(30), customerOrder = id(31), rejectedOrder = id(32), item = id(40)

const file = async (path) => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
const migration = (name) => file(`../migrations/${name}`)
const value = async (text, args) => (await db.query(text, args)).rows[0].value
const displayName = (user) => value('SELECT operator_display_name($1) AS value', [user])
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

// Đặt tạm tên / trạng thái cho một tài khoản rồi trả lại như cũ.
async function withOperator(user, { name = null, active = true }, run) {
  const [old] = (await db.query('SELECT display_name, is_active FROM mevo_operators WHERE user_id=$1', [user])).rows
  await db.query('UPDATE mevo_operators SET display_name=$2, is_active=$3 WHERE user_id=$1', [user, name, active])
  try {
    return await run()
  } finally {
    await db.query('UPDATE mevo_operators SET display_name=$2, is_active=$3 WHERE user_id=$1', [user, old.display_name, old.is_active])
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
      rejected_at timestamptz, rejection_reason_code text, rejection_reason_note text, created_by uuid);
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
    INSERT INTO order_items(id,order_id,item_name,quantity,item_price,selected_toppings)
      VALUES('${item}','${staffOrder}','Bia',2,20000,'[]');
  `)

  await db.exec(await file('prod-defs/157/list_open_table_sessions.sql'))
  await db.exec(await migration('156_order_caller_name.sql'))
  listBefore = await asUser(cashier, listSessions)
  await db.exec(await migration('157_open_sessions_created_by_name.sql'))
})

after(async () => db.close())

test('display_name được cắt khoảng trắng', async () => {
  await withOperator(staff, { name: '  Lan ' }, async () => assert.equal(await displayName(staff), 'Lan'))
})

test('không có display_name thì ra tên vai trò', async () => {
  for (const [user, role] of [[owner, 'Chủ quán'], [manager, 'Quản lý'], [cashier, 'Thu ngân'],
    [staff, 'Nhân viên phục vụ'], [superadmin, 'MEVO']]) {
    await withOperator(user, { name: null }, async () => assert.equal(await displayName(user), role))
    await withOperator(user, { name: '   ' }, async () => assert.equal(await displayName(user), role))
  }
})

test('display_name là email thì không lộ, ra tên vai trò', async () => {
  await withOperator(staff, { name: 'a@b.vn' }, async () => assert.equal(await displayName(staff), 'Nhân viên phục vụ'))
})

test('người dùng không phải tài khoản quán, hoặc null, ra null', async () => {
  assert.equal(await displayName(stranger), null)
  assert.equal(await displayName(null), null)
})

test('tài khoản đã khoá vẫn ra tên', async () => {
  await withOperator(staff, { name: 'Lan', active: false }, async () => assert.equal(await displayName(staff), 'Lan'))
})

const callerName = (user, order) => asUser(user, () => value('SELECT get_order_caller_name($1) AS value', [order]))

test('get_order_caller_name: nhân viên cùng quán đọc được tên', async () => {
  assert.equal(await callerName(cashier, staffOrder), 'Lan')
})

test('get_order_caller_name: người quán khác và đơn không tồn tại bị từ chối', async () => {
  await assert.rejects(callerName(otherOwner, staffOrder), /Không có quyền/)
  await assert.rejects(callerName(cashier, id(999)), /Không có quyền/)
  await assert.rejects(callerName(superadmin, id(999)), /Không có quyền/)
})

test('get_order_caller_name: đơn khách quét QR ra null', async () => {
  assert.equal(await callerName(cashier, customerOrder), null)
})

test('vai anon không gọi được get_order_caller_name', async () => {
  await db.exec('SET ROLE anon')
  try {
    await assert.rejects(db.query('SELECT get_order_caller_name($1)', [staffOrder]), /permission denied/)
  } finally {
    await db.exec('RESET ROLE')
  }
})

test('vai authenticated không gọi trực tiếp được operator_display_name', async () => {
  await assert.rejects(asUser(cashier, () => displayName(staff)), /permission denied/)
})

test('sau 157: đơn thường và đơn bị từ chối có created_by_name, phần còn lại giữ nguyên', async () => {
  const listAfter = await asUser(cashier, listSessions)
  const [bill] = listAfter
  assert.deepEqual(bill.orders.map((o) => [o.id, o.created_by_name]), [[staffOrder, 'Lan'], [customerOrder, null]])
  assert.deepEqual(bill.rejected_orders.map((o) => [o.id, o.created_by_name]), [[rejectedOrder, 'Thu ngân']])

  for (const order of [...bill.orders, ...bill.rejected_orders]) {
    assert.ok('created_by_name' in order)
    delete order.created_by_name
  }
  assert.deepEqual(listAfter, listBefore)
})

test('chạy 157 lần hai thì lỗi và hàm không đổi', async () => {
  const patched = await definition()
  await assert.rejects(db.exec(await migration('157_open_sessions_created_by_name.sql')), /mig 157/)
  assert.equal(await definition(), patched)
})
