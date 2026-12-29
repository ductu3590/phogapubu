// 167 — phiếu huỷ món: get_void_slip dựng dữ liệu phiếu từ DB, hàng đợi in nhận kind 'void_slip'.
// Nạp THẬT: mig 114, 156, 165, 167 và bản chụp các hàm đang chạy trên prod (prod-defs/165, prod-defs/112).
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
const owner = id(3), cashier = id(4), staff = id(5), otherCashier = id(6)
const menuItem = id(7), pos = id(8), kitchen = id(9)

const file = async (path) => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
const migration = (name) => file(`../migrations/${name}`)

const one = async (text, args) => (await db.query(text, args)).rows[0]
const value = async (text, args) => (await one(text, args)).value

async function asRole(role, user, run) {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user ?? ''])
  await db.exec(`SET ROLE ${role}`)
  try {
    return await run()
  } finally {
    await db.exec('RESET ROLE')
  }
}
const asUser = (user, run) => asRole('authenticated', user, run)

const slip = (user, item, change = null) => asUser(user, () =>
  value('SELECT get_void_slip($1,$2) AS value', [item, change]))
const ask = (user, item, quantity, reason) => asUser(user, () =>
  value('SELECT request_item_void($1,$2,$3) AS value', [item, quantity, reason]))
const approve = (user, request) => asUser(user, () =>
  value('SELECT decide_item_void($1,true) AS value', [request]))
const voidItem = (user, item, type, reason = null) => asUser(user, () =>
  value('SELECT pos_void_order_item($1,$2,$3) AS value', [item, type, reason]))
const restore = (user, item) => asUser(user, () => value('SELECT pos_restore_order_item($1) AS value', [item]))
// Trả id của lần sửa số lượng vừa ghi
async function setQuantity(user, item, quantity, reason = 'gõ nhầm') {
  await asUser(user, () => value('SELECT pos_set_order_item_quantity($1,$2,$3) AS value', [item, quantity, reason]))
  return value('SELECT id AS value FROM order_item_quantity_changes WHERE order_item_id=$1 ORDER BY changed_at DESC LIMIT 1', [item])
}
const sameMoment = (a, b) => assert.equal(new Date(a).getTime(), new Date(b).getTime())

let next = 100
async function bill() {
  const [session, table, order, item, other] = Array.from({ length: 5 }, () => id(next++))
  const label = `Bàn ${next}`
  await db.query('INSERT INTO tables VALUES($1,$2)', [table, label])
  await db.query(`INSERT INTO table_sessions(id,store_id,status) VALUES($1,$2,'open')`, [session, store])
  await db.query('INSERT INTO session_tables VALUES($1,$2,true)', [session, table])
  await db.query(`INSERT INTO orders(id,store_id,session_id,table_id,status,order_source,order_type,total_amount)
    VALUES($1,$2,$3,$4,'confirmed','staff','dine_in',130000)`, [order, store, session, table])
  await db.query(`INSERT INTO order_items(id,order_id,menu_item_id,item_name,item_price,quantity,selected_toppings) VALUES
    ($1,$2,$3,'Bia hơi',20000,5,'[{"name":"Đá","price":1000},{"name":"Chanh","price":2000}]'),
    ($4,$2,NULL,'Lạc rang',30000,1,'[]')`, [item, order, menuItem, other])
  return { session, order, item, other, label }
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
    -- Supabase cấp sẵn mọi quyền cho anon/authenticated trên bảng, hàm mới: REVOKE trong mig phải gỡ được.
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    CREATE TABLE stores(id uuid PRIMARY KEY, name text);
    CREATE TABLE mevo_operators(user_id uuid PRIMARY KEY, store_id uuid, role text NOT NULL, is_active boolean NOT NULL DEFAULT true, display_name text);
    CREATE TABLE store_workflow_settings(store_id uuid PRIMARY KEY, kitchen_release_policy text, staff_order_release_policy text);
    CREATE TABLE menu_categories(id uuid PRIMARY KEY, store_id uuid NOT NULL, name text);
    CREATE TABLE tables(id uuid PRIMARY KEY, table_number text NOT NULL);
    CREATE TABLE table_sessions(id uuid PRIMARY KEY, store_id uuid NOT NULL, status text NOT NULL, close_reason text, last_activity_at timestamptz);
    CREATE TABLE session_tables(session_id uuid, table_id uuid, is_open boolean NOT NULL DEFAULT true);
    CREATE TABLE orders(
      id uuid PRIMARY KEY, store_id uuid NOT NULL, session_id uuid, table_id uuid, status text NOT NULL, order_source text NOT NULL,
      order_type text, total_amount integer NOT NULL, payment_amount integer,
      bill_discount_amount integer NOT NULL DEFAULT 0, voucher_id uuid, created_by uuid,
      updated_at timestamptz, payment_received_at timestamptz);
    CREATE TABLE order_items(
      id uuid PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE, menu_item_id uuid, item_name text NOT NULL,
      item_price integer NOT NULL, quantity integer NOT NULL, selected_toppings jsonb NOT NULL DEFAULT '[]'::jsonb,
      void_type text, void_reason text, voided_at timestamptz, voided_by uuid);
    CREATE TABLE order_item_quantity_changes(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), store_id uuid NOT NULL, order_id uuid NOT NULL,
      order_item_id uuid NOT NULL REFERENCES order_items(id) ON DELETE CASCADE, item_name text NOT NULL,
      old_quantity integer NOT NULL, new_quantity integer NOT NULL, reason text NOT NULL, changed_by uuid,
      changed_at timestamptz NOT NULL DEFAULT now());

    CREATE FUNCTION is_store_scoped_operator(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS(SELECT 1 FROM mevo_operators WHERE user_id=auth.uid() AND is_active AND store_id=p) $$;
    CREATE FUNCTION is_store_pos_operator(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS(SELECT 1 FROM mevo_operators WHERE user_id=auth.uid() AND is_active AND store_id=p
        AND role IN ('store_owner','store_manager','store_cashier')) $$;
    CREATE FUNCTION is_store_owner_of(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS(SELECT 1 FROM mevo_operators WHERE user_id=auth.uid() AND is_active AND store_id=p AND role='store_owner') $$;
    CREATE FUNCTION store_workflow_snapshot(p uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{}'::jsonb $$;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;

    INSERT INTO stores VALUES('${store}','A'),('${otherStore}','B');
    INSERT INTO mevo_operators(user_id,store_id,role,display_name) VALUES
      ('${owner}','${store}','store_owner','Tú'),('${cashier}','${store}','store_cashier','Thu'),
      ('${staff}','${store}','store_staff','Lan'),('${otherCashier}','${otherStore}','store_cashier','Khác');
  `)
  for (const name of ['pos_void_order_item', 'pos_set_order_item_quantity', 'pos_restore_order_item', 'recompute_order_total']) {
    await db.exec(await file(`prod-defs/165/${name}.sql`))
  }
  await db.exec(await file('prod-defs/112/bills_report_table_label.sql'))
  for (const name of ['114_print_stations_jobs.sql', '156_order_caller_name.sql', '165_item_void_requests.sql', '167_void_slip.sql']) {
    await db.exec(await migration(name))
  }
  await db.exec(`INSERT INTO print_stations(id,store_id,name,is_pos,is_default_kitchen) VALUES
    ('${pos}','${store}','Quầy',true,false),('${kitchen}','${store}','Bếp',false,true)`)
})

after(async () => db.close())

test('cả dòng, nhân viên xin và thu ngân duyệt: đủ trường, có người xin và người duyệt, không có tiền', async () => {
  const b = await bill()
  const { request_id } = await ask(staff, b.item, 5, 'Hết bia')
  await approve(cashier, request_id)
  const { event_key, at, ...rest } = await slip(cashier, b.item)
  assert.deepEqual(rest, {
    store_id: store, table_label: b.label, item_name: 'Bia hơi', toppings: ['Đá', 'Chanh'], quantity: 5,
    reason: 'Hết bia', requested_by_name: 'Lan', decided_by_name: 'Thu', menu_item_id: menuItem,
  })
  const row = await one('SELECT voided_at, extract(epoch FROM voided_at)::text AS epoch FROM order_items WHERE id=$1', [b.item])
  assert.equal(event_key, `item:${b.item}:${row.epoch}`)
  sameMoment(at, row.voided_at)
})

test('một phần: số lượng = cũ − mới, khoá theo lần sửa, lý do và người xin của lần đó', async () => {
  const b = await bill()
  const { request_id } = await ask(staff, b.item, 2, 'Gọi thừa')
  const { change_id } = await approve(owner, request_id)
  const got = await slip(cashier, b.item, change_id)
  assert.deepEqual(
    [got.event_key, got.quantity, got.reason, got.requested_by_name, got.decided_by_name, got.item_name, got.table_label],
    [`change:${change_id}`, 2, 'Gọi thừa', 'Lan', 'Tú', 'Bia hơi', b.label])
  sameMoment(got.at, (await one('SELECT changed_at FROM order_item_quantity_changes WHERE id=$1', [change_id])).changed_at)

  // Lần giảm sau do thu ngân tự làm: không mượn người xin của lần trước
  const second = await setQuantity(cashier, b.item, 2)
  const later = await slip(cashier, b.item, second)
  assert.deepEqual([later.quantity, later.requested_by_name, later.decided_by_name], [1, null, 'Thu'])
})

test('thu ngân tự giảm đủ số nhân viên đang xin: phiếu của lần giảm đó ghi tên người xin', async () => {
  const b = await bill()
  await ask(staff, b.item, 2, 'Gọi thừa')
  const got = await slip(cashier, b.item, await setQuantity(cashier, b.item, 3))
  assert.deepEqual([got.quantity, got.requested_by_name, got.decided_by_name], [2, 'Lan', 'Thu'])
})

test('thu ngân tự bỏ món, không ai xin, không lý do, không topping: người xin và lý do null, toppings rỗng', async () => {
  const b = await bill()
  await voidItem(cashier, b.other, 'cancelled')
  const got = await slip(owner, b.other)
  assert.deepEqual(
    [got.item_name, got.quantity, got.toppings, got.reason, got.requested_by_name, got.decided_by_name, got.menu_item_id],
    ['Lạc rang', 1, [], null, null, 'Thu', null])
})

test('món chưa bỏ, món tặng → lỗi', async () => {
  const b = await bill()
  await assert.rejects(slip(cashier, b.item), /Món này chưa bị bỏ/)
  await voidItem(cashier, b.item, 'gift')
  await assert.rejects(slip(cashier, b.item), /Món này chưa bị bỏ/)
})

test('lần tăng số lượng → lỗi', async () => {
  const b = await bill()
  const up = await setQuantity(cashier, b.item, 8)
  await assert.rejects(slip(cashier, b.item, up), /không giảm số lượng/)
})

test('change_id của món khác, change_id không có, món không có → lỗi', async () => {
  const b = await bill()
  const other = await bill()
  const change = await setQuantity(cashier, other.item, 3)
  await assert.rejects(slip(cashier, b.item, change), /Không tìm thấy lần giảm số lượng/)
  await assert.rejects(slip(cashier, b.item, id(999999)), /Không tìm thấy lần giảm số lượng/)
  await assert.rejects(slip(cashier, id(999999)), /Không tìm thấy món/)
})

test('thu ngân quán khác, nhân viên phục vụ → lỗi quyền; anon không gọi được', async () => {
  const b = await bill()
  const change = await setQuantity(cashier, b.item, 4)
  await voidItem(cashier, b.item, 'cancelled')
  for (const user of [otherCashier, staff]) {
    for (const c of [null, change]) await assert.rejects(slip(user, b.item, c), /Bạn không có quyền/)
  }
  await assert.rejects(asRole('anon', null, () => db.query('SELECT get_void_slip($1)', [b.item])), /permission denied/)
})

test('bỏ → khôi phục → bỏ lại: hai event_key khác nhau, gọi lại cùng lần bỏ thì giữ nguyên', async () => {
  const b = await bill()
  const { request_id } = await ask(staff, b.item, 5, 'Hết bia')
  await approve(cashier, request_id)
  const first = await slip(cashier, b.item)
  assert.equal((await slip(owner, b.item)).event_key, first.event_key)
  await restore(cashier, b.item)
  await assert.rejects(slip(cashier, b.item), /Món này chưa bị bỏ/)
  await voidItem(cashier, b.item, 'cancelled', 'Bỏ lại')
  const second = await slip(cashier, b.item)
  assert.notEqual(second.event_key, first.event_key)
  assert.deepEqual([second.reason, second.requested_by_name], ['Bỏ lại', null])
})

test("print_jobs nhận kind 'void_slip', vẫn nhận các loại cũ và chặn loại lạ; in lại phiếu lỗi được", async () => {
  const insert = (kind) => value(`INSERT INTO print_jobs(store_id,station_id,kind,ref,dedupe_key,created_by,status)
    VALUES($1,$2,$3,'{"request":{"kind":"x"}}',$4,$5,'failed') RETURNING id AS value`, [store, kitchen, kind, `k:${kind}`, cashier])
  const job = await insert('void_slip')
  for (const kind of ['kitchen_ticket', 'table_slip', 'bill', 'day_report', 'shift_report', 'test']) await insert(kind)
  await assert.rejects(insert('lạ'), /print_jobs_kind_check/)

  const { job_id } = await asUser(cashier, () => value('SELECT retry_print_job($1) AS value', [job]))
  const again = await one('SELECT kind, station_id, ref FROM print_jobs WHERE id=$1', [job_id])
  assert.deepEqual(again, { kind: 'void_slip', station_id: kitchen, ref: { request: { kind: 'x' }, retried: true } })
})
