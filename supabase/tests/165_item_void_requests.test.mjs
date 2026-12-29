// 165–166 — nhân viên xin huỷ món, thu ngân duyệt; tiền chỉ đổi khi đã duyệt. POS và màn nhân viên đọc yêu cầu
// qua `void_request` của từng món trong list_open_table_sessions.
// Nạp THẬT: mig 156, 165, 166 và bản chụp các hàm đang chạy trên prod (prod-defs/165, prod-defs/166).
// Phần còn lại là bảng, hàm giả. PGlite chỉ có một kết nối: thứ tự khoá / đua kiểm ở supabase/tests/race.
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
const owner = id(3), manager = id(4), cashier = id(5), staff = id(6), otherStaff = id(7), otherCashier = id(8)
const superadmin = id(9), inactive = id(10)

const file = async (path) => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
const migration = (name) => file(`../migrations/${name}`)
const M165 = '165_item_void_requests.sql'
const M166 = '166_open_sessions_void_request.sql'
const LIST = 'public.list_open_table_sessions(uuid)'
const LIST_SNAPSHOT = 'prod-defs/166/list_open_table_sessions.sql'

const rows = async (text, args) => (await db.query(text, args)).rows
const one = async (text, args) => (await rows(text, args))[0]
const value = async (text, args) => (await one(text, args)).value
const definition = (sig) => value(`SELECT pg_get_functiondef('${sig}'::regprocedure) AS value`)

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

const ask = (user, item, quantity, reason = 'Khách đổi ý') => asUser(user, () =>
  value('SELECT request_item_void($1,$2,$3) AS value', [item, quantity, reason]))
const decide = (user, request, approve) => asUser(user, () =>
  value('SELECT decide_item_void($1,$2) AS value', [request, approve]))
const voidItem = (user, item, type, reason = null) => asUser(user, () =>
  value('SELECT pos_void_order_item($1,$2,$3) AS value', [item, type, reason]))
const setQuantity = (user, item, quantity) => asUser(user, () =>
  value('SELECT pos_set_order_item_quantity($1,$2,$3) AS value', [item, quantity, 'gõ nhầm']))
const restore = (user, item) => asUser(user, () => value('SELECT pos_restore_order_item($1) AS value', [item]))

const listed = async (session) => (await asUser(cashier, () =>
  value('SELECT list_open_table_sessions($1) AS value', [store]))).find((s) => s.session_id === session)
const listedItem = async (b) => (await listed(b.session)).orders
  .find((o) => o.id === b.order).items.find((i) => i.id === b.item)
const storedItem = (b) => one('SELECT quantity, void_type, void_reason, voided_by FROM order_items WHERE id=$1', [b.item])
const total = (b) => value('SELECT total_amount AS value FROM orders WHERE id=$1', [b.order])
const requests = (b) => rows(
  'SELECT id, quantity, reason, status, requested_by, decided_by FROM order_item_void_requests WHERE order_item_id=$1 ORDER BY requested_at, id', [b.item])
const lastActivity = (b) => value('SELECT last_activity_at AS value FROM table_sessions WHERE id=$1', [b.session])
const UNTOUCHED = { quantity: 5, void_type: null, void_reason: null, voided_by: null }

const OPENED = '2026-12-28 10:30+07'
let next = 100
// Một bàn, một đơn hai món: món thử (5 × 20.000) và món khác (1 × 30.000) → 130.000.
async function bill({ status = 'confirmed', source = 'staff', paid = false, voucher = null } = {}) {
  const [session, table, order, item, other] = Array.from({ length: 5 }, () => id(next++))
  await db.query('INSERT INTO tables VALUES($1,$2)', [table, `Bàn ${next}`])
  await db.query(`INSERT INTO table_sessions(id,store_id,table_id,status,opened_at,last_activity_at)
    VALUES($1,$2,$3,'open',$4,$4)`, [session, store, table, OPENED])
  await db.query('INSERT INTO session_tables VALUES($1,$2,true)', [session, table])
  await db.query(`INSERT INTO orders(id,store_id,session_id,status,order_source,total_amount,payment_amount,created_at,payment_received_at,voucher_id)
    VALUES($1,$2,$3,$4,$5,130000,130000,$6,$7,$8)`,
  [order, store, session, status, source, OPENED, paid ? OPENED : null, voucher])
  await db.query(`INSERT INTO order_items(id,order_id,item_name,item_price,quantity) VALUES
    ($1,$2,'Bia hơi',20000,5),($3,$2,'Lạc rang',30000,1)`, [item, order, other])
  return { session, order, item, other }
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    -- Supabase cấp sẵn mọi quyền cho anon/authenticated trên bảng, hàm mới: REVOKE trong mig phải gỡ được.
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    CREATE TABLE stores(id uuid PRIMARY KEY);
    CREATE TABLE mevo_operators(user_id uuid PRIMARY KEY, store_id uuid, role text NOT NULL, is_active boolean NOT NULL DEFAULT true, display_name text);
    CREATE TABLE tables(id uuid PRIMARY KEY, table_number text NOT NULL);
    CREATE TABLE table_sessions(
      id uuid PRIMARY KEY, store_id uuid NOT NULL, table_id uuid, is_open_ordering boolean, status text NOT NULL,
      close_reason text, opened_at timestamptz, opened_by text, last_activity_at timestamptz,
      host_zalo_user_id text, host_device_id text, bill_discount_type text, bill_discount_value integer,
      customer_name text, note text);
    CREATE TABLE session_tables(session_id uuid, table_id uuid, is_open boolean NOT NULL DEFAULT true);
    CREATE TABLE orders(
      id uuid PRIMARY KEY, store_id uuid NOT NULL, session_id uuid, status text NOT NULL, order_source text NOT NULL,
      total_amount integer NOT NULL, payment_amount integer, bill_discount_amount integer NOT NULL DEFAULT 0,
      voucher_id uuid, created_at timestamptz NOT NULL, updated_at timestamptz, payment_received_at timestamptz,
      rejected_at timestamptz, rejection_reason_code text, rejection_reason_note text, created_by uuid,
      confirmed_at timestamptz, confirmed_by uuid, rejected_by uuid);
    CREATE TABLE reservations(id uuid PRIMARY KEY, session_id uuid, customer_name text NOT NULL, party_size integer NOT NULL, arrived_at timestamptz);
    CREATE TABLE order_items(
      id uuid PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE, item_name text NOT NULL,
      item_price integer NOT NULL, quantity integer NOT NULL, selected_toppings jsonb,
      void_type text, void_reason text, voided_at timestamptz, voided_by uuid);
    CREATE TABLE order_item_quantity_changes(
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), store_id uuid NOT NULL, order_id uuid NOT NULL,
      order_item_id uuid NOT NULL REFERENCES order_items(id) ON DELETE CASCADE, item_name text NOT NULL,
      old_quantity integer NOT NULL, new_quantity integer NOT NULL, reason text NOT NULL, changed_by uuid,
      changed_at timestamptz NOT NULL DEFAULT now());

    CREATE FUNCTION is_store_scoped_operator(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS(SELECT 1 FROM mevo_operators WHERE user_id=auth.uid() AND is_active AND (role='mevo_superadmin' OR store_id=p)) $$;
    CREATE FUNCTION is_store_pos_operator(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS(SELECT 1 FROM mevo_operators WHERE user_id=auth.uid() AND is_active AND store_id=p
        AND role IN ('store_owner','store_manager','store_cashier')) $$;
    CREATE FUNCTION expire_stale_table_sessions(p uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
    -- Chính sách từng kênh đổi được theo test; mặc định: khách phải duyệt, nhân viên vào thẳng bếp.
    CREATE FUNCTION store_workflow_snapshot(p uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
      SELECT jsonb_build_object(
        'kitchen_release_policy', COALESCE(NULLIF(current_setting('test.kitchen_policy', true), ''), 'pos_confirmation'),
        'staff_order_release_policy', COALESCE(NULLIF(current_setting('test.staff_policy', true), ''), 'automatic')) $$;

    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;

    INSERT INTO stores VALUES('${store}'),('${otherStore}');
    INSERT INTO mevo_operators(user_id,store_id,role,is_active,display_name) VALUES
      ('${owner}','${store}','store_owner',true,NULL),('${manager}','${store}','store_manager',true,NULL),
      ('${cashier}','${store}','store_cashier',true,'Thu'),('${staff}','${store}','store_staff',true,'Lan'),
      ('${otherStaff}','${otherStore}','store_staff',true,NULL),('${otherCashier}','${otherStore}','store_cashier',true,NULL),
      ('${superadmin}',NULL,'mevo_superadmin',true,NULL),('${inactive}','${store}','store_staff',false,NULL);
  `)

  for (const name of ['pos_void_order_item', 'pos_set_order_item_quantity', 'pos_restore_order_item', 'recompute_order_total']) {
    await db.exec(await file(`prod-defs/165/${name}.sql`))
  }
  await db.exec(await file(LIST_SNAPSHOT))
  await db.exec(await migration('156_order_caller_name.sql'))
  await db.exec(await migration(M165))
  await db.exec(await migration(M166))
})

after(async () => db.close())

test('nhân viên xin huỷ: tiền và số lượng chưa đổi, danh sách phiên có void_request pending kèm tên người xin', async () => {
  const b = await bill()
  assert.equal((await listedItem(b)).void_request, null)
  const result = await ask(staff, b.item, 2, ' \n Khách đổi ý\t')
  assert.deepEqual([result.ok, result.already], [true, false])
  assert.deepEqual(await storedItem(b), UNTOUCHED)
  assert.equal(await total(b), 130000)

  const item = await listedItem(b)
  const { requested_at, ...request } = item.void_request
  assert.deepEqual(request, {
    id: result.request_id, quantity: 2, reason: 'Khách đổi ý', status: 'pending', requested_by_name: 'Lan',
  })
  assert.ok(Math.abs(Date.now() - new Date(requested_at)) < 60_000)
  assert.deepEqual([item.quantity, item.price, item.qty_changes], [5, 20000, []])
  // Món khác trong cùng đơn không dính
  assert.equal((await listed(b.session)).orders[0].items.find((i) => i.id === b.other).void_request, null)
  // Chạm phiên để tín hiệu trực tiếp sẵn có đánh thức POS
  assert.ok((await lastActivity(b)) > new Date(OPENED))
})

test('mọi vai của quán đều xin được', async () => {
  for (const user of [owner, manager, cashier, staff]) {
    const b = await bill()
    assert.equal((await ask(user, b.item, 1)).ok, true)
    assert.equal((await requests(b))[0].requested_by, user)
  }
})

test('xin lần hai khi đang chờ → already true, vẫn một dòng pending', async () => {
  const b = await bill()
  const first = await ask(staff, b.item, 2)
  assert.deepEqual(await ask(cashier, b.item, 5, 'lý do khác'), { ok: true, request_id: first.request_id, already: true })
  const all = await requests(b)
  assert.deepEqual(all.map((r) => [r.quantity, r.reason, r.status]), [[2, 'Khách đổi ý', 'pending']])
  // Chỉ mục duy nhất chặn cả đường ghi thẳng
  await assert.rejects(db.query(`INSERT INTO order_item_void_requests(store_id,order_id,order_item_id,quantity,reason,requested_by)
    VALUES($1,$2,$3,1,'x',$4)`, [store, b.order, b.item, staff]), /duplicate key/)
})

test('duyệt cả dòng → void_type cancelled, void_reason = lý do xin, tổng đơn giảm đúng, change_id null', async () => {
  const b = await bill()
  const { request_id } = await ask(staff, b.item, 5, 'Hết bia')
  await db.query('UPDATE table_sessions SET last_activity_at=$2 WHERE id=$1', [b.session, OPENED])
  assert.deepEqual(await decide(cashier, request_id, true), { ok: true, order_item_id: b.item, change_id: null })
  assert.deepEqual(await storedItem(b), { quantity: 5, void_type: 'cancelled', void_reason: 'Hết bia', voided_by: cashier })
  assert.equal(await total(b), 30000)
  const [request] = await requests(b)
  assert.deepEqual([request.status, request.decided_by], ['approved', cashier])
  assert.equal((await listedItem(b)).void_request, null)
  assert.ok((await lastActivity(b)) > new Date(OPENED))
  // Phiếu huỷ (mig 167) tìm người xin theo thời điểm này
  assert.equal(await value(`SELECT r.decided_at = i.voided_at AS value FROM order_item_void_requests r
    JOIN order_items i ON i.id = r.order_item_id WHERE r.id=$1`, [request_id]), true)
})

test('duyệt 2 trên 5 → số lượng còn 3, có dòng order_item_quantity_changes 5→3 với đúng lý do, change_id khác null', async () => {
  const b = await bill()
  // Lần sửa khác mang giờ MUỘN hơn (giao dịch mở sau mà ghi trước): change_id không được trỏ nhầm sang nó
  await db.query(`INSERT INTO order_item_quantity_changes(store_id,order_id,order_item_id,item_name,old_quantity,new_quantity,reason,changed_at)
    VALUES($1,$2,$3,'Bia hơi',5,3,'lần khác',now() + interval '1 hour')`, [store, b.order, b.item])
  const { request_id } = await ask(staff, b.item, 2, 'Gọi thừa')
  const result = await decide(manager, request_id, true)
  assert.deepEqual([result.ok, result.order_item_id], [true, b.item])
  assert.deepEqual(
    await one('SELECT order_item_id, old_quantity, new_quantity, reason, changed_by FROM order_item_quantity_changes WHERE id=$1', [result.change_id]),
    { order_item_id: b.item, old_quantity: 5, new_quantity: 3, reason: 'Gọi thừa', changed_by: manager })
  assert.deepEqual(await storedItem(b), { ...UNTOUCHED, quantity: 3 })
  assert.equal(await total(b), 90000)
  const [request] = await requests(b)
  assert.deepEqual([request.status, request.decided_by], ['approved', manager])
  assert.equal((await listedItem(b)).void_request, null)
  assert.equal(await value(`SELECT r.decided_at = c.changed_at AS value FROM order_item_void_requests r,
    order_item_quantity_changes c WHERE r.id=$1 AND c.id=$2`, [request_id, result.change_id]), true)
})

test('không duyệt → món giữ nguyên, status rejected, danh sách trả rejected; xin lại được', async () => {
  const b = await bill()
  const first = await ask(staff, b.item, 5)
  await db.query('UPDATE table_sessions SET last_activity_at=$2 WHERE id=$1', [b.session, OPENED])
  assert.deepEqual(await decide(cashier, first.request_id, false), { ok: true, order_item_id: b.item, change_id: null })
  assert.deepEqual(await storedItem(b), UNTOUCHED)
  assert.equal(await total(b), 130000)
  assert.ok((await lastActivity(b)) > new Date(OPENED))
  assert.equal((await requests(b))[0].decided_by, cashier)
  let request = (await listedItem(b)).void_request
  assert.deepEqual([request.id, request.status], [first.request_id, 'rejected'])

  const second = await ask(staff, b.item, 1)
  assert.equal(second.already, false)
  request = (await listedItem(b)).void_request
  assert.deepEqual([request.id, request.status, request.quantity], [second.request_id, 'pending', 1])
  // Yêu cầu mới được duyệt thì yêu cầu cũ bị từ chối không hiện lại
  await decide(cashier, second.request_id, true)
  assert.equal((await listedItem(b)).void_request, null)
})

test('duyệt lần hai → lỗi "Yêu cầu này đã được xử lý"', async () => {
  const b = await bill()
  const { request_id } = await ask(staff, b.item, 2)
  await decide(cashier, request_id, true)
  for (const approve of [true, false]) {
    await assert.rejects(decide(owner, request_id, approve), /Yêu cầu này đã được xử lý/)
  }
  assert.equal((await storedItem(b)).quantity, 3)
  assert.equal((await requests(b))[0].status, 'approved')

  const c = await bill()
  const rejected = await ask(staff, c.item, 2)
  await decide(cashier, rejected.request_id, false)
  await assert.rejects(decide(cashier, rejected.request_id, true), /Yêu cầu này đã được xử lý/)
  assert.deepEqual(await storedItem(c), UNTOUCHED)
})

test('thu ngân tự giảm đủ số đang xin → yêu cầu thành approved, duyệt sau đó báo lỗi, không trừ hai lần', async () => {
  for (const [asked, left] of [[2, 3], [2, 1]]) {
    const b = await bill()
    const { request_id } = await ask(staff, b.item, asked)
    await setQuantity(cashier, b.item, left)
    const [request] = await requests(b)
    assert.deepEqual([request.status, request.decided_by], ['approved', cashier])
    assert.equal((await listedItem(b)).void_request, null)
    await assert.rejects(decide(cashier, request_id, true), /Yêu cầu này đã được xử lý/)
    assert.deepEqual(await storedItem(b), { ...UNTOUCHED, quantity: left })
    // Phiếu huỷ (mig 167) tìm người xin theo thời điểm này
    assert.equal(await value(`SELECT r.decided_at = c.changed_at AS value FROM order_item_void_requests r
      JOIN order_item_quantity_changes c ON c.order_item_id = r.order_item_id WHERE r.id=$1`, [request_id]), true)
  }
})

test('thu ngân tăng số lượng, hoặc sửa cột khác của món → yêu cầu vẫn chờ', async () => {
  const b = await bill()
  const { request_id } = await ask(staff, b.item, 1)
  await setQuantity(cashier, b.item, 8)
  await db.query("UPDATE order_items SET item_name='Bia tươi', quantity=quantity WHERE id=$1", [b.item])
  assert.equal((await requests(b))[0].status, 'pending')
  assert.notEqual((await decide(cashier, request_id, true)).change_id, null)
  assert.equal((await storedItem(b)).quantity, 7)
})

test('giảm từng ít một, mỗi lần dưới số xin → vẫn chờ; còn ít hơn số xin thì duyệt lỗi, món giữ nguyên', async () => {
  const b = await bill()
  const { request_id } = await ask(staff, b.item, 3)
  for (const quantity of [4, 2]) {
    await setQuantity(cashier, b.item, quantity)
    assert.equal((await requests(b))[0].status, 'pending')
  }
  await assert.rejects(decide(cashier, request_id, true), /Món đã thay đổi, xem lại bill/)
  assert.deepEqual(await storedItem(b), { ...UNTOUCHED, quantity: 2 })
  assert.equal((await requests(b))[0].status, 'pending')
  // Vẫn gỡ được yêu cầu bằng Không duyệt
  assert.equal((await decide(cashier, request_id, false)).ok, true)
})

test('đơn đã thu / đã huỷ / món đã bỏ / lượt chưa duyệt → request_item_void báo lỗi, không tạo dòng', async () => {
  const gone = await bill()
  await voidItem(cashier, gone.item, 'cancelled')
  const gift = await bill()
  await voidItem(cashier, gift.item, 'gift')
  const cases = [
    [await bill({ paid: true }), /Bill này không còn được điều chỉnh/],
    [await bill({ status: 'cancelled' }), /Bill này không còn được điều chỉnh/],
    [await bill({ voucher: id(900) }), /Bill này không còn được điều chỉnh/],
    [gone, /Món đã được Bỏ\/Tặng/],
    [gift, /Món đã được Bỏ\/Tặng/],
    [await bill({ status: 'pending', source: 'customer' }), /Lượt này chưa được duyệt, nhờ thu ngân từ chối cả lượt/],
  ]
  for (const [b, error] of cases) {
    await assert.rejects(ask(staff, b.item, 1), error)
    assert.deepEqual(await requests(b), [])
  }
})

test('"lượt chưa duyệt" khớp needs_pos_confirmation của danh sách ở mọi kênh và chính sách', async () => {
  let blocked = 0
  try {
    for (const kitchen of ['pos_confirmation', 'automatic']) {
      for (const staffPolicy of ['pos_confirmation', 'automatic']) {
        await db.query("SELECT set_config('test.kitchen_policy',$1,false), set_config('test.staff_policy',$2,false)", [kitchen, staffPolicy])
        for (const source of ['customer', 'staff', 'pos', 'reservation_preorder']) {
          for (const status of ['pending', 'confirmed']) {
            const b = await bill({ status, source })
            const label = `${source} ${status}, bếp ${kitchen}, nhân viên ${staffPolicy}`
            if ((await listed(b.session)).orders[0].needs_pos_confirmation) {
              blocked++
              await assert.rejects(ask(staff, b.item, 1), /chưa được duyệt/, label)
            } else {
              assert.equal((await ask(staff, b.item, 1)).already, false, label)
            }
          }
        }
      }
    }
  } finally {
    await db.exec('RESET test.kitchen_policy; RESET test.staff_policy')
  }
  assert.equal(blocked, 4) // khách khi bếp chờ duyệt (×2) + nhân viên khi kênh nhân viên chờ duyệt (×2)
})

test('số lượng, lý do sai → lỗi, không tạo dòng; món / yêu cầu không tồn tại → lỗi', async () => {
  const b = await bill()
  for (const quantity of [0, -1, 6, null]) {
    await assert.rejects(ask(staff, b.item, quantity), /Số lượng xin huỷ phải từ 1 đến/)
  }
  for (const reason of ['', ' \n\t ', null]) {
    await assert.rejects(ask(staff, b.item, 1, reason), /Cần ghi lý do huỷ món/)
  }
  await assert.rejects(ask(staff, b.item, 1, 'ă'.repeat(201)), /Lý do tối đa 200 ký tự/)
  assert.deepEqual(await requests(b), [])
  assert.equal((await ask(staff, b.item, 1, ` ${'ă'.repeat(200)} `)).ok, true)

  await assert.rejects(ask(staff, id(999999), 1), /Không tìm thấy món trong bill/)
  await assert.rejects(decide(cashier, id(999999), true), /Không tìm thấy yêu cầu/)
  const [{ id: request }] = await requests(b)
  await assert.rejects(decide(cashier, request, null), /Cần chọn duyệt hay không duyệt/)
})

test('nhân viên phục vụ gọi decide_item_void → lỗi quyền; nhân viên quán khác gọi request_item_void → lỗi quyền', async () => {
  const b = await bill()
  for (const user of [otherStaff, otherCashier, superadmin, inactive, id(999)]) {
    await assert.rejects(ask(user, b.item, 1), /Bạn không có quyền xin huỷ món/)
  }
  assert.deepEqual(await requests(b), [])

  const { request_id } = await ask(staff, b.item, 5)
  for (const user of [staff, otherCashier, superadmin]) {
    for (const approve of [true, false]) {
      await assert.rejects(decide(user, request_id, approve), /Bạn không có quyền duyệt huỷ món/)
    }
  }
  // Không có đường nào khác để phục vụ tự bỏ món
  await assert.rejects(voidItem(staff, b.item, 'cancelled'), /không có quyền/)
  await assert.rejects(setQuantity(staff, b.item, 1), /không có quyền/)
  assert.deepEqual(await storedItem(b), UNTOUCHED)
  assert.equal((await requests(b))[0].status, 'pending')
})

test('thu ngân tự bỏ món đang xin → approved; tặng → rejected; khôi phục → void_request null', async () => {
  const cancelled = await bill()
  await ask(staff, cancelled.item, 2)
  await voidItem(cashier, cancelled.item, 'cancelled', 'thu ngân bỏ')
  let [request] = await requests(cancelled)
  assert.deepEqual([request.status, request.decided_by], ['approved', cashier])
  assert.equal((await listedItem(cancelled)).void_request, null)
  await restore(cashier, cancelled.item)
  assert.equal((await listedItem(cancelled)).void_request, null)
  assert.equal((await requests(cancelled)).length, 1)

  const gift = await bill()
  await ask(staff, gift.item, 2)
  await voidItem(cashier, gift.item, 'gift')
  ;[request] = await requests(gift)
  assert.deepEqual([request.status, request.decided_by], ['rejected', cashier])
  assert.equal((await listedItem(gift)).void_request, null)

  // Bỏ món không có yêu cầu chờ: không đụng yêu cầu cũ đã xử lý
  const old = await bill()
  const { request_id } = await ask(staff, old.item, 1)
  await decide(owner, request_id, false)
  await voidItem(cashier, old.item, 'cancelled')
  ;[request] = await requests(old)
  assert.deepEqual([request.status, request.decided_by], ['rejected', owner])
})

test('bill đã thu sau khi xin: duyệt thì lỗi, yêu cầu vẫn chờ, món giữ nguyên', async () => {
  const b = await bill()
  const { request_id } = await ask(staff, b.item, 5)
  await db.query('UPDATE orders SET payment_received_at=now() WHERE id=$1', [b.order])
  await assert.rejects(decide(cashier, request_id, true), /Bill này không còn được điều chỉnh/)
  assert.deepEqual(await storedItem(b), UNTOUCHED)
  assert.equal((await requests(b))[0].status, 'pending')
})

test('đơn dời sang mâm khác: yêu cầu đi theo đơn, duyệt chạm phiên mới', async () => {
  const [b, target] = [await bill(), await bill()]
  const { request_id } = await ask(staff, b.item, 2)
  await db.query('UPDATE orders SET session_id=$2 WHERE id=$1', [b.order, target.session])
  await db.query('UPDATE table_sessions SET last_activity_at=$1', [OPENED])
  const moved = { ...b, session: target.session }
  assert.equal((await listedItem(moved)).void_request.id, request_id)
  await decide(cashier, request_id, false)
  assert.ok((await lastActivity(moved)) > new Date(OPENED))
  assert.deepEqual(await lastActivity(b), new Date(OPENED))
})

test('bàn hết hạn còn nợ: vẫn xin và duyệt được như các RPC sửa bill, phiên không mở lại', async () => {
  const b = await bill()
  await db.query("UPDATE table_sessions SET status='closed', close_reason='expired' WHERE id=$1", [b.session])
  const { request_id } = await ask(staff, b.item, 2)
  assert.equal((await listedItem(b)).void_request.id, request_id)
  assert.notEqual((await decide(cashier, request_id, true)).change_id, null)
  assert.equal((await storedItem(b)).quantity, 3)
  assert.equal((await listed(b.session)).status, 'closed')
})

test('không xin được món ở đơn không có bàn, hoặc bàn đã đóng không phải vì hết hạn', async () => {
  const loose = await bill()
  await db.query('UPDATE orders SET session_id=NULL WHERE id=$1', [loose.order])
  await assert.rejects(ask(staff, loose.item, 1), /Món này chưa gắn với bàn nào, không xin huỷ được/)
  assert.deepEqual(await requests(loose), [])

  // Bỏ bàn (staff_reset) để lại đơn đang nấu: POS và màn nhân viên không còn thấy bàn này
  for (const reason of ['staff_reset', null]) {
    const closed = await bill({ status: 'cooking' })
    await db.query("UPDATE table_sessions SET status='closed', close_reason=$2 WHERE id=$1", [closed.session, reason])
    assert.equal(await listed(closed.session), undefined)
    await assert.rejects(ask(staff, closed.item, 1), /Bàn đã đóng, không xin huỷ được nữa/)
    assert.deepEqual(await requests(closed), [])
  }
})

test('xoá món (sửa món đặt trước) thì yêu cầu đi theo, không chặn', async () => {
  const b = await bill()
  await ask(staff, b.item, 1)
  await db.query('DELETE FROM order_items WHERE id=$1', [b.item])
  assert.deepEqual(await requests(b), [])
})

test('authenticated INSERT / UPDATE thẳng vào bảng → bị từ chối; anon SELECT → bị từ chối', async () => {
  const b = await bill()
  const { request_id } = await ask(staff, b.item, 1)
  for (const user of [staff, cashier, owner]) {
    for (const [text, args] of [
      [`INSERT INTO order_item_void_requests(store_id,order_id,order_item_id,quantity,reason,requested_by)
        VALUES($1,$2,$3,1,'x',$4)`, [store, b.order, b.other, user]],
      ["UPDATE order_item_void_requests SET status='approved' WHERE id=$1", [request_id]],
      ['DELETE FROM order_item_void_requests WHERE id=$1', [request_id]],
    ]) {
      await assert.rejects(asUser(user, () => db.query(text, args)), /permission denied/)
    }
  }
  await assert.rejects(asRole('anon', null, () => db.query('SELECT 1 FROM order_item_void_requests')), /permission denied/)
  // Đọc thẳng: chỉ thấy yêu cầu của quán mình
  const seen = (user) => asUser(user, () => rows('SELECT id FROM order_item_void_requests WHERE id=$1', [request_id]))
  assert.equal((await seen(staff)).length, 1)
  assert.equal((await seen(otherStaff)).length, 0)
})

test('quyền gọi hàm: hai RPC chỉ authenticated, hàm trigger không ai', async () => {
  const can = (role, sig) => value('SELECT has_function_privilege($1,$2,$3) AS value', [role, sig, 'EXECUTE'])
  for (const sig of ['public.request_item_void(uuid,integer,text)', 'public.decide_item_void(uuid,boolean)']) {
    assert.deepEqual([await can('anon', sig), await can('authenticated', sig)], [false, true], sig)
  }
  const [{ sig }] = await rows(`SELECT p.oid::regprocedure::text AS sig FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
    WHERE t.tgrelid='public.order_items'::regclass AND NOT t.tgisinternal`)
  assert.deepEqual([await can('anon', sig), await can('authenticated', sig)], [false, false], sig)
})

test('chỉ khối orders có void_request; lượt bị từ chối giữ nguyên hình cũ', async () => {
  const b = await bill()
  const refused = id(next++), refusedItem = id(next++)
  await db.query(`INSERT INTO orders(id,store_id,session_id,status,order_source,total_amount,created_at,rejected_at)
    VALUES($1,$2,$3,'cancelled','customer',20000,$4,$4)`, [refused, store, b.session, OPENED])
  await db.query("INSERT INTO order_items(id,order_id,item_name,item_price,quantity) VALUES($1,$2,'Nem',20000,1)", [refusedItem, refused])
  const session = await listed(b.session)
  assert.ok('void_request' in session.orders[0].items[0])
  assert.equal(session.rejected_orders[0].items[0].id, refusedItem)
  assert.ok(!('void_request' in session.rejected_orders[0].items[0]))
})

test('chạy 166 hai lần → lần hai RAISE, hàm không bị vá chồng', async () => {
  const patched = await definition(LIST)
  assert.equal(patched.split("'void_request'").length - 1, 1)
  await assert.rejects(db.exec(await migration(M166)), /mig 166.*đã được vá rồi/)
  assert.equal(await definition(LIST), patched)
})

test('166: thân hàm prod lệch neo, hoặc thiếu mig 165 → RAISE, hàm không đổi', async () => {
  const snapshot = await file(LIST_SNAPSHOT)
  const anchor = "'qty_changes', COALESCE(("
  const cases = [
    [snapshot.replace(anchor, "'qty_changes', coalesce(("), '', /neo khớp 1 lần/],
    [snapshot, 'ALTER TABLE order_item_void_requests RENAME TO moved_away', /áp mig 165 trước/],
  ]
  for (const [body, setup, error] of cases) {
    await db.exec('BEGIN')
    try {
      await db.exec(body)
      await db.exec(setup)
      const before166 = await definition(LIST)
      await db.exec('SAVEPOINT s')
      await assert.rejects(db.exec(await migration(M166)), error)
      await db.exec('ROLLBACK TO SAVEPOINT s')
      assert.equal(await definition(LIST), before166)
    } finally {
      await db.exec('ROLLBACK')
    }
  }
})
