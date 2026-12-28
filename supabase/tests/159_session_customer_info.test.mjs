// 159–161 — tên khách và ghi chú của bàn: thu ngân / phục vụ gõ tay, POS đọc qua list_open_table_sessions,
// nhập mâm không làm mất. Nạp THẬT: mig 156, 159, 160, 161 và bản chụp hai hàm đang chạy trên prod
// (prod-defs/160, prod-defs/161). Phần còn lại là bảng, hàm giả.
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
const owner = id(3), manager = id(4), cashier = id(5), staff = id(6), otherOwner = id(7), stranger = id(9)

const file = async (path) => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
const migration = (name) => file(`../migrations/${name}`)
const M159 = '159_session_customer_info.sql'
const M160 = '160_open_sessions_customer_info.sql'
const M161 = '161_merge_keeps_customer_info.sql'
const LIST = 'public.list_open_table_sessions(uuid)'
const MERGE = 'public.merge_session_into_tray(uuid,uuid)'

const rows = async (text, args) => (await db.query(text, args)).rows
const one = async (text, args) => (await rows(text, args))[0]
const value = async (text, args) => (await one(text, args)).value
const definition = (sig) => value(`SELECT pg_get_functiondef('${sig}'::regprocedure) AS value`)

async function asUser(user, run) {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user])
  await db.exec('SET ROLE authenticated')
  try {
    return await run()
  } finally {
    await db.exec('RESET ROLE')
  }
}

const setInfo = (user, session, name = null, note = null) => asUser(user, () =>
  value('SELECT set_session_info($1,$2,$3) AS value', [session, name, note]))
const listed = async (session) => (await asUser(cashier, () =>
  value('SELECT list_open_table_sessions($1) AS value', [store]))).find((s) => s.session_id === session)
const stored = (session) => one('SELECT customer_name, note FROM table_sessions WHERE id=$1', [session])
const merge = (user, source, target) => asUser(user, () =>
  value('SELECT merge_session_into_tray($1,$2) AS value', [source, target]))

let next = 100
async function open({ status = 'open', tableNumber } = {}) {
  const session = id(next++), table = id(next++)
  await db.query('INSERT INTO tables VALUES($1,$2)', [table, tableNumber ?? `Bàn ${next}`])
  await db.query(`INSERT INTO table_sessions(id,store_id,table_id,status,opened_at,last_activity_at)
    VALUES($1,$2,$3,$4,'2026-12-28 10:00+07','2026-12-28 10:30+07')`, [session, store, table, status])
  await db.query('INSERT INTO session_tables VALUES($1,$2,true)', [session, table])
  return session
}
const seat = async (session, name, size, at) => {
  const reservation = id(next++)
  await db.query('INSERT INTO reservations VALUES($1,$2,$3,$4,$5)', [reservation, session, name, size, at])
  return reservation
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    -- Supabase cấp sẵn EXECUTE cho anon/authenticated trên mọi hàm mới: REVOKE trong mig phải gỡ được.
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    CREATE TABLE mevo_operators(user_id uuid PRIMARY KEY, store_id uuid, role text NOT NULL, is_active boolean NOT NULL DEFAULT true, display_name text);
    CREATE TABLE tables(id uuid PRIMARY KEY, table_number text NOT NULL);
    CREATE TABLE table_sessions(
      id uuid PRIMARY KEY, store_id uuid NOT NULL, table_id uuid, is_open_ordering boolean, status text NOT NULL,
      close_reason text, closed_at timestamptz, closed_by uuid, opened_at timestamptz, opened_by text,
      last_activity_at timestamptz, host_zalo_user_id text, host_device_id text,
      bill_discount_type text, bill_discount_value integer, bill_discount_set_by uuid, bill_discount_set_at timestamptz);
    CREATE TABLE table_session_discount_changes(
      store_id uuid, session_id uuid, old_type text, old_value integer, new_type text, new_value integer,
      changed_by uuid, changed_at timestamptz);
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
    CREATE FUNCTION is_store_pos_operator(p uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
      SELECT EXISTS(SELECT 1 FROM mevo_operators WHERE user_id=auth.uid() AND is_active AND store_id=p
        AND role IN ('store_owner','store_manager','store_cashier')) $$;
    CREATE FUNCTION expire_stale_table_sessions(p uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
    CREATE FUNCTION store_workflow_snapshot(p uuid) RETURNS jsonb LANGUAGE sql AS $$
      SELECT '{"kitchen_release_policy":"pos_confirmation","staff_order_release_policy":"automatic"}'::jsonb $$;

    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;

    INSERT INTO mevo_operators(user_id,store_id,role) VALUES
      ('${owner}','${store}','store_owner'),('${manager}','${store}','store_manager'),('${cashier}','${store}','store_cashier'),
      ('${staff}','${store}','store_staff'),('${otherOwner}','${otherStore}','store_owner');
  `)

  await db.exec(await file('prod-defs/160/list_open_table_sessions.sql'))
  await db.exec(await file('prod-defs/161/merge_session_into_tray.sql'))
  await db.exec(await migration('156_order_caller_name.sql'))
  await db.exec(await migration(M159))
  await db.exec(await migration(M160))
  await db.exec(await migration(M161))
})

after(async () => db.close())

test('sửa tên và ghi chú: cắt khoảng trắng, danh sách bàn trả đúng; không tính là khách hoạt động', async () => {
  const s = await open()
  assert.deepEqual(await setInfo(cashier, s, '  Chị Hoa ', '\n ít đá \t'), { ok: true })
  const bill = await listed(s)
  assert.deepEqual([bill.guest_name, bill.note, bill.party_size], ['Chị Hoa', 'ít đá', null])
  assert.equal(new Date(bill.last_activity_at).toISOString(), '2026-12-28T03:30:00.000Z')
})

test('bàn chưa gõ gì: guest_name, note là null', async () => {
  const bill = await listed(await open())
  assert.ok('guest_name' in bill && 'note' in bill)
  assert.deepEqual([bill.guest_name, bill.note], [null, null])
})

test('NULL là không đổi; chuỗi rỗng hoặc toàn khoảng trắng là xoá', async () => {
  const s = await open()
  await setInfo(cashier, s, 'Anh Nam')
  await setInfo(cashier, s, null, 'gần cửa')
  assert.deepEqual(await stored(s), { customer_name: 'Anh Nam', note: 'gần cửa' })
  await setInfo(cashier, s)
  assert.deepEqual(await stored(s), { customer_name: 'Anh Nam', note: 'gần cửa' })
  await setInfo(cashier, s, '')
  assert.deepEqual(await stored(s), { customer_name: null, note: 'gần cửa' })
  await setInfo(cashier, s, null, '  \n ')
  assert.deepEqual(await stored(s), { customer_name: null, note: null })
})

test('tên gõ tay đè tên đặt bàn, xoá thì hiện lại; số khách giữ nguyên', async () => {
  const s = await open()
  await seat(s, 'Anh Long', 6, '2026-12-28 11:00+07')
  await setInfo(cashier, s, 'Anh Long béo')
  let bill = await listed(s)
  assert.deepEqual([bill.guest_name, bill.party_size], ['Anh Long béo', 6])
  await setInfo(cashier, s, '')
  bill = await listed(s)
  assert.deepEqual([bill.guest_name, bill.party_size], ['Anh Long', 6])
})

test('quá dài thì lỗi và không ghi gì; đúng 60 / 200 ký tự thì được', async () => {
  const s = await open()
  await assert.rejects(setInfo(cashier, s, 'ă'.repeat(61), 'x'), /Tên khách tối đa 60 ký tự/)
  await assert.rejects(setInfo(cashier, s, 'x', 'ă'.repeat(201)), /Ghi chú tối đa 200 ký tự/)
  assert.deepEqual(await stored(s), { customer_name: null, note: null })
  await setInfo(cashier, s, ` ${'ă'.repeat(60)} `, 'â'.repeat(200))
  assert.deepEqual(await stored(s), { customer_name: 'ă'.repeat(60), note: 'â'.repeat(200) })
  // CHECK của cột chặn cả đường ghi thẳng
  await assert.rejects(db.query('UPDATE table_sessions SET customer_name=$2 WHERE id=$1', [s, 'a'.repeat(61)]), /check/)
  await assert.rejects(db.query('UPDATE table_sessions SET note=$2 WHERE id=$1', [s, 'a'.repeat(201)]), /check/)
})

test('quyền: mọi vai của quán sửa được; người quán khác, người lạ bị chặn; anon không có EXECUTE', async () => {
  const s = await open()
  for (const user of [owner, manager, cashier, staff]) {
    assert.deepEqual(await setInfo(user, s, `do ${user.slice(-1)}`), { ok: true })
  }
  for (const user of [otherOwner, stranger]) {
    await assert.rejects(setInfo(user, s, 'phá'), /Không có quyền sửa bàn này/)
  }
  assert.equal((await stored(s)).customer_name, 'do 6')
  const sig = 'public.set_session_info(uuid,text,text)'
  const can = (role) => value('SELECT has_function_privilege($1,$2,$3) AS value', [role, sig, 'EXECUTE'])
  assert.equal(await can('anon'), false)
  assert.equal(await can('authenticated'), true)
})

test('phiên đã đóng hoặc không tồn tại', async () => {
  const closed = await open({ status: 'closed' })
  await assert.rejects(setInfo(cashier, closed, 'x'), /Bàn đã đóng, không sửa được nữa/)
  await assert.rejects(setInfo(cashier, id(999999), 'x'), /Không tìm thấy bàn/)
})

test('nhập mâm: đích không tên nhận tên gõ tay của nguồn', async () => {
  const [src, dst] = [await open(), await open()]
  await setInfo(cashier, src, 'Chị Hoa')
  await merge(cashier, src, dst)
  assert.equal((await listed(dst)).guest_name, 'Chị Hoa')
})

test('nhập mâm: đặt bàn của nguồn chuyển sang đích, giữ tên và số khách', async () => {
  const [src, dst] = [await open(), await open()]
  const reservation = await seat(src, 'Anh Long', 6, '2026-12-28 11:00+07')
  await merge(cashier, src, dst)
  const bill = await listed(dst)
  assert.deepEqual([bill.guest_name, bill.party_size], ['Anh Long', 6])
  assert.equal(await value('SELECT session_id AS value FROM reservations WHERE id=$1', [reservation]), dst)
})

test('nhập mâm: tên đặt bàn của đích không đổi dù khách nguồn đến trước; số khách cộng lại', async () => {
  const [src, dst] = [await open(), await open()]
  await seat(dst, 'Anh Nam', 4, '2026-12-28 11:30+07')
  await seat(src, 'Anh Long', 6, '2026-12-28 11:00+07')
  await merge(cashier, src, dst)
  const bill = await listed(dst)
  assert.deepEqual([bill.guest_name, bill.party_size], ['Anh Nam', 10])
})

test('nhập mâm: tên gõ tay của đích thắng', async () => {
  const [src, dst] = [await open(), await open()]
  await setInfo(cashier, dst, 'Anh Nam')
  await setInfo(cashier, src, 'Chị Hoa')
  await merge(cashier, src, dst)
  assert.equal((await listed(dst)).guest_name, 'Anh Nam')
})

test('nhập mâm: tên đặt bàn của đích thắng tên gõ tay của nguồn', async () => {
  const [src, dst] = [await open(), await open()]
  await seat(dst, 'Anh Nam', 4, '2026-12-28 11:30+07')
  await setInfo(cashier, src, 'Chị Hoa')
  await merge(cashier, src, dst)
  assert.equal((await listed(dst)).guest_name, 'Anh Nam')
})

test('nhập mâm: nguồn vừa gõ tay vừa có đặt bàn thì mang tên gõ tay', async () => {
  const [src, dst] = [await open(), await open()]
  await seat(src, 'Anh Long', 6, '2026-12-28 11:00+07')
  await setInfo(cashier, src, 'Chị Hoa')
  await merge(cashier, src, dst)
  const bill = await listed(dst)
  assert.deepEqual([bill.guest_name, bill.party_size], ['Chị Hoa', 6])
})

test('nhập mâm: tên đặt bàn dài hơn 60 ký tự thì cắt, không chặn việc nhập', async () => {
  const [src, dst] = [await open(), await open()]
  await seat(src, 'ô'.repeat(70), 2, '2026-12-28 11:00+07')
  await merge(cashier, src, dst)
  assert.equal((await stored(dst)).customer_name, 'ô'.repeat(60))
})

test('nhập mâm: nối ghi chú bằng " · ", một bên thì không có dấu, quá 200 thì cắt', async () => {
  const cases = [
    ['gần cửa', 'có trẻ em', 'gần cửa · có trẻ em'],
    ['gần cửa', null, 'gần cửa'],
    [null, 'có trẻ em', 'có trẻ em'],
    [null, null, null],
    ['a'.repeat(150), 'b'.repeat(150), `${'a'.repeat(150)} · ${'b'.repeat(47)}`],
  ]
  for (const [target, source, expected] of cases) {
    const [src, dst] = [await open(), await open()]
    await setInfo(cashier, dst, null, target)
    await setInfo(cashier, src, null, source)
    await merge(cashier, src, dst)
    assert.equal((await stored(dst)).note, expected)
  }
})

test('nhập mâm giữ phần cũ: đơn, bàn chuyển; giảm giá nguồn bỏ kèm nhật ký', async () => {
  const [src, dst] = [await open(), await open()]
  const order = id(next++)
  await db.query(`INSERT INTO orders(id,store_id,session_id,status,order_source,total_amount,created_at)
    VALUES($1,$2,$3,'confirmed','staff',40000,now())`, [order, store, src])
  await db.query("UPDATE table_sessions SET bill_discount_type='percent', bill_discount_value=10 WHERE id=$1", [src])
  assert.deepEqual(await merge(cashier, src, dst), { ok: true, orders_moved: 1, tables_moved: 1 })
  assert.equal(await value('SELECT session_id AS value FROM orders WHERE id=$1', [order]), dst)
  assert.equal((await listed(dst)).tables.length, 2)
  assert.deepEqual(
    await one('SELECT status, close_reason, bill_discount_type FROM table_sessions WHERE id=$1', [src]),
    { status: 'closed', close_reason: 'merged', bill_discount_type: null })
  assert.deepEqual(
    await rows('SELECT old_type, old_value, new_type, changed_by FROM table_session_discount_changes WHERE session_id=$1', [src]),
    [{ old_type: 'percent', old_value: 10, new_type: null, changed_by: cashier }])
})

test('nhập mâm: nhân viên phục vụ vẫn bị chặn, không có gì chuyển', async () => {
  const [src, dst] = [await open(), await open()]
  await setInfo(cashier, src, 'Chị Hoa')
  await assert.rejects(merge(staff, src, dst), /được nhập mâm/)
  assert.deepEqual(await stored(dst), { customer_name: null, note: null })
})

test('vá lần hai thì lỗi và hàm không đổi', async () => {
  for (const [name, sig, error] of [[M160, LIST, /mig 160/], [M161, MERGE, /mig 161/]]) {
    const patched = await definition(sig)
    await assert.rejects(db.exec(await migration(name)), error)
    assert.equal(await definition(sig), patched)
  }
})

test('thân hàm prod lệch neo thì RAISE, hàm không đổi', async () => {
  const cases = [
    [M160, LIST, 'prod-defs/160/list_open_table_sessions.sql', 'guest_data.party_size,', 'guest_data.party_size AS party_size,'],
    [M161, MERGE, 'prod-defs/161/merge_session_into_tray.sql',
      'update orders set session_id = p_target_session_id', 'update orders set  session_id = p_target_session_id'],
  ]
  for (const [name, sig, snapshot, from, to] of cases) {
    await db.exec('BEGIN')
    try {
      const original = await file(snapshot)
      assert.ok(original.includes(from))
      await db.exec(original.replace(from, to))
      const drifted = await definition(sig)
      await db.exec('SAVEPOINT s')
      await assert.rejects(db.exec(await migration(name)), /neo/)
      await db.exec('ROLLBACK TO SAVEPOINT s')
      assert.equal(await definition(sig), drifted)
    } finally {
      await db.exec('ROLLBACK')
    }
  }
})
