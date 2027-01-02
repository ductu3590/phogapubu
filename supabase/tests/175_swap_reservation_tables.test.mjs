// Mig 175 — hai khách đặt chưa đến đổi bàn cho nhau: đổi cả hai hoặc không đổi gì.
import { after, afterEach, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const pgliteModule = process.env.PGLITE_MODULE
  ? process.env.PGLITE_MODULE.startsWith('file:')
    ? process.env.PGLITE_MODULE
    : pathToFileURL(process.env.PGLITE_MODULE).href
  : '@electric-sql/pglite'
const { PGlite } = await import(pgliteModule)
const db = new PGlite()

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const owner = id(1)
const staff = id(2)
const otherOwner = id(3)
const superadmin = id(4)
const store = id(10)
const otherStore = id(11)
const table1 = id(20)
const table2 = id(21)
const table3 = id(22)
const table4 = id(23)
const otherTable = id(24)

async function rejected(fn, message) {
  await db.exec('SAVEPOINT expected_error')
  await assert.rejects(fn, message)
  await db.exec('ROLLBACK TO SAVEPOINT expected_error')
}

async function login(uid) {
  await db.exec('RESET ROLE')
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [uid])
  await db.exec('SET LOCAL ROLE authenticated')
}

async function localArrival(daysFromToday, time = '11:00') {
  return (await db.query(
    `SELECT (((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + $1::integer)::timestamp + $2::time)
      AT TIME ZONE 'Asia/Ho_Chi_Minh' AS value`,
    [daysFromToday, time],
  )).rows[0].value
}

async function createBooking(clientRequestId, { arrivalAt = null, partySize = 2 } = {}) {
  return (await db.query(
    'SELECT create_reservation($1, $2, $3, $4, $5, NULL, NULL, $6) AS value',
    [store, 'Nguyễn Văn A', '0900000000', partySize, arrivalAt ?? await localArrival(1), clientRequestId],
  )).rows[0].value
}

async function confirm(reservationId, tableIds) {
  return (await db.query(
    'SELECT confirm_reservation($1, string_to_array($2, $3)::uuid[], NULL) AS value',
    [reservationId, tableIds.join(','), ','],
  )).rows[0].value
}

async function arrive(reservationId) {
  return (await db.query('SELECT arrive_reservation($1) AS value', [reservationId])).rows[0].value
}

async function activeTables(reservationId) {
  return (await db.query(
    `SELECT table_id
     FROM reservation_tables
     WHERE reservation_id = $1 AND released_at IS NULL
     ORDER BY table_id`,
    [reservationId],
  )).rows.map((row) => row.table_id)
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE SCHEMA extensions;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    CREATE FUNCTION extensions.digest(p_value text, p_algorithm text) RETURNS bytea
      LANGUAGE sql IMMUTABLE STRICT AS $$
        SELECT decode(md5(p_value) || md5('reservation-token:' || p_value), 'hex')
      $$;

    CREATE TABLE stores (
      id uuid PRIMARY KEY, name text NOT NULL,
      is_active boolean NOT NULL DEFAULT true,
      is_accepting_orders boolean NOT NULL DEFAULT true,
      serving_hours jsonb NOT NULL DEFAULT '[]'::jsonb
    );
    CREATE TABLE tables (
      id uuid PRIMARY KEY, store_id uuid NOT NULL REFERENCES stores(id),
      table_number text NOT NULL, is_active boolean NOT NULL DEFAULT true,
      UNIQUE(id, store_id)
    );
    CREATE TABLE table_sessions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), store_id uuid NOT NULL REFERENCES stores(id),
      table_id uuid NOT NULL REFERENCES tables(id), status text NOT NULL DEFAULT 'open',
      opened_by text NOT NULL DEFAULT 'customer', opened_at timestamptz NOT NULL DEFAULT now(),
      last_activity_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz,
      closed_by uuid, close_reason text, is_open_ordering boolean NOT NULL DEFAULT false
    );
    CREATE TABLE session_tables (
      session_id uuid NOT NULL REFERENCES table_sessions(id),
      table_id uuid NOT NULL REFERENCES tables(id), is_open boolean NOT NULL DEFAULT true,
      PRIMARY KEY(session_id, table_id)
    );
    CREATE TABLE orders (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), store_id uuid NOT NULL REFERENCES stores(id),
      session_id uuid REFERENCES table_sessions(id), status text NOT NULL DEFAULT 'pending',
      total_amount integer NOT NULL DEFAULT 0, order_source text NOT NULL DEFAULT 'customer',
      payment_received_at timestamptz, payment_received_via text, payment_received_by uuid,
      payment_instrument text
    );
    CREATE TABLE store_workflow_settings (
      store_id uuid PRIMARY KEY REFERENCES stores(id), reservations_enabled boolean NOT NULL DEFAULT true,
      reservation_preorder_enabled boolean NOT NULL DEFAULT true,
      minimum_advance_minutes integer NOT NULL DEFAULT 30, booking_horizon_days integer NOT NULL DEFAULT 7,
      slot_interval_minutes integer NOT NULL DEFAULT 15, default_table_capacity integer NOT NULL DEFAULT 6,
      planning_hold_minutes integer NOT NULL DEFAULT 180,
      reservation_preorder_edit_cutoff_minutes integer NOT NULL DEFAULT 30
    );
    CREATE TABLE mevo_operators (
      user_id uuid PRIMARY KEY REFERENCES auth.users(id), store_id uuid REFERENCES stores(id),
      role text NOT NULL, is_active boolean NOT NULL DEFAULT true
    );
    CREATE FUNCTION is_store_scoped_operator(p_store_id uuid) RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT EXISTS (SELECT 1 FROM mevo_operators
          WHERE user_id = auth.uid() AND is_active
            AND (store_id = p_store_id OR role = 'mevo_superadmin'))
      $$;
    CREATE FUNCTION is_store_owner_of(p_store_id uuid) RETURNS boolean
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT EXISTS (SELECT 1 FROM mevo_operators
          WHERE user_id = auth.uid() AND is_active AND role = 'store_owner' AND store_id = p_store_id)
      $$;
    CREATE FUNCTION open_session_id_for_table(p_table_id uuid) RETURNS uuid
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
        SELECT st.session_id FROM session_tables st JOIN table_sessions s ON s.id = st.session_id
        WHERE st.table_id = p_table_id AND st.is_open AND s.status = 'open' LIMIT 1
      $$;
    CREATE FUNCTION lock_table_for_session(p_table_id uuid) RETURNS void
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
        BEGIN RETURN; END
      $$;
    CREATE PUBLICATION supabase_realtime;

    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
    GRANT SELECT ON table_sessions, session_tables, orders TO authenticated;
    INSERT INTO auth.users(id) VALUES ('${owner}'), ('${staff}'), ('${otherOwner}'), ('${superadmin}');
    INSERT INTO stores(id, name, serving_hours) VALUES
      ('${store}', 'Bảo Lương', '[{"open":"11:00","close":"22:00"}]'),
      ('${otherStore}', 'Quán khác', '[{"open":"11:00","close":"22:00"}]');
    INSERT INTO tables(id, store_id, table_number) VALUES
      ('${table1}', '${store}', 'Bàn 1'), ('${table2}', '${store}', 'Bàn 2'),
      ('${table3}', '${store}', 'Bàn 3'), ('${table4}', '${store}', 'Bàn 4'),
      ('${otherTable}', '${otherStore}', 'Bàn khác');
    INSERT INTO store_workflow_settings(store_id) VALUES ('${store}'), ('${otherStore}');
    INSERT INTO mevo_operators(user_id, store_id, role) VALUES
      ('${owner}', '${store}', 'store_owner'), ('${staff}', '${store}', 'store_staff'),
      ('${otherOwner}', '${otherStore}', 'store_owner'), ('${superadmin}', NULL, 'mevo_superadmin');
  `)

  for (const migration of [
    '052_reservation_schema.sql',
    '053_reservation_customer_rpcs.sql',
    '054_reservation_operator_rpcs.sql',
    '054a_reservation_operator_grants.sql',
    '055_reservation_arrival.sql',
    '056_reservation_session_completion.sql',
    '057_reservation_operations_queue.sql',
    '058_reservation_queue_hold_window.sql',
    '068_reservation_queue_session_id.sql',
    '078a_bl4_restore_prearrival_hold.sql',
    '109_reservation_hold_future_occupied_table.sql',
    '175_swap_reservation_tables.sql',
  ]) {
    await db.exec(await readFile(new URL(`../migrations/${migration}`, import.meta.url), 'utf8'))
  }
})

beforeEach(async () => { await db.exec('BEGIN') })
afterEach(async () => { await db.exec('ROLLBACK'); await db.exec('RESET ROLE') })
after(async () => { await db.close() })

// Mặc định người bấm nhìn thấy đúng bàn hiện tại; truyền `seen` để giả màn hình đã cũ.
const heldNow = async (r) => (await db.query('SELECT table_id FROM reservation_tables WHERE reservation_id = $1 AND released_at IS NULL', [r])).rows.map((x) => x.table_id)
const ids = (list) => `{${list.join(',')}}`
let seen = new Map()
beforeEach(() => { seen = new Map() })
const swap = (a, b) => db.query('SELECT swap_reservation_tables($1, $2, $3::uuid[], $4::uuid[])', [a, b, ids(seen.get(a) ?? []), ids(seen.get(b) ?? [])])
const look = async (...rs) => { for (const r of rs) seen.set(r, await heldNow(r)) }
const move = (r, to) => db.query('SELECT move_reservation_tables($1, $2::uuid[], $3::uuid[])', [r, ids(seen.get(r) ?? []), ids(to)])
const booked = async (n, time, tableIds, days = 1) => {
  const { reservation_id } = await createBooking(id(n), { arrivalAt: await localArrival(days, time) })
  await login(owner)
  await confirm(reservation_id, tableIds)
  await db.exec('RESET ROLE')
  await look(reservation_id)
  return reservation_id
}

test('đổi trọn bộ bàn, giữ nguyên giờ và số khách, khung giữ theo giờ của từng khách, có nhật ký hai bên', async () => {
  const a = await booked(30, '18:30', [table1, table2])
  const b = await booked(31, '19:00', [table3])
  const before = (await db.query('SELECT id, arrival_at, party_size, status FROM reservations ORDER BY id')).rows
  await login(owner)
  await swap(a, b)
  await db.exec('RESET ROLE')

  assert.deepEqual(await activeTables(a), [table3])
  assert.deepEqual(await activeTables(b), [table1, table2])
  assert.deepEqual((await db.query('SELECT id, arrival_at, party_size, status FROM reservations ORDER BY id')).rows, before)
  const wrong = await db.query(`SELECT 1 FROM reservation_tables rt JOIN reservations r ON r.id = rt.reservation_id
    WHERE rt.released_at IS NULL AND (rt.hold_starts_at <> r.arrival_at - interval '60 minutes'
      OR rt.hold_ends_at <> r.arrival_at + make_interval(mins => r.planning_hold_minutes))`)
  assert.equal(wrong.rows.length, 0)
  const events = (await db.query(`SELECT reservation_id, actor_id, before_value->'table_numbers' AS tu, after_value->'table_numbers' AS den, note
    FROM reservation_events WHERE event_type = 'rescheduled_by_store'`)).rows
  const note = 'Đổi bàn với khách đặt khác tại POS'
  assert.deepEqual(events.find((e) => e.reservation_id === a), { reservation_id: a, actor_id: owner, tu: ['Bàn 1', 'Bàn 2'], den: ['Bàn 3'], note })
  assert.deepEqual(events.find((e) => e.reservation_id === b), { reservation_id: b, actor_id: owner, tu: ['Bàn 3'], den: ['Bàn 1', 'Bàn 2'], note })
  assert.equal(events.length, 2)
})

test('bấm lại từ màn hình cũ bị từ chối; nhìn lại rồi đổi lần nữa thì về như cũ', async () => {
  const a = await booked(30, '18:30', [table1])
  const b = await booked(31, '19:00', [table2])
  await login(owner)
  await swap(a, b)
  await rejected(() => swap(a, b), /vừa thay đổi ở máy khác/) // bấm lại từ màn hình cũ: không đổi ngược
  await db.exec('RESET ROLE')
  await look(a, b)
  await login(owner)
  await swap(b, a)
  await db.exec('RESET ROLE')
  assert.deepEqual([await activeTables(a), await activeTables(b)], [[table1], [table2]])
})

test('hai khách khác khung giờ có chung một bàn vẫn đổi được phần còn lại', async () => {
  const a = await booked(30, '11:00', [table1, table2])
  const b = await booked(31, '19:00', [table2, table3])
  await login(owner)
  await swap(a, b)
  await db.exec('RESET ROLE')
  assert.deepEqual([await activeTables(a), await activeTables(b)], [[table2, table3], [table1, table2]])
})

test('vướng khách thứ ba: báo lỗi, không khách nào mất bàn', async () => {
  const b = await booked(31, '18:00', [table1])
  const c = await booked(33, '12:30', [table3])
  const d = await booked(34, '17:30', [table3])
  await login(owner)
  // c (12:30) giữ bàn 3; đổi với b (18:00) thì b vào bàn 3, đè khung giữ 17:30 của d.
  await rejected(() => swap(c, b), /đã được giữ cho đặt bàn khác/)
  await rejected(() => move(b, [table3]), /đã được giữ cho đặt bàn khác/)
  await db.exec('RESET ROLE')
  assert.deepEqual([await activeTables(b), await activeTables(c), await activeTables(d)], [[table1], [table3], [table3]])
})

test('bàn đang có người ngồi: khách hẹn còn xa vẫn đổi được, đã vào 60 phút trước giờ hẹn thì từ chối', async () => {
  const a = await booked(30, '12:00', [table1])
  const b = await booked(31, '18:00', [table2])
  const session = (await db.query('INSERT INTO table_sessions(store_id, table_id) VALUES ($1, $2) RETURNING id', [store, table1])).rows[0].id
  await db.query('INSERT INTO session_tables(session_id, table_id) VALUES ($1, $2)', [session, table1])
  await login(owner)
  await swap(a, b)
  await db.exec('RESET ROLE')
  assert.deepEqual([await activeTables(a), await activeTables(b)], [[table2], [table1]])
  // Kéo cả hai về sát giờ hẹn (cùng lúc để vẫn cùng ngày), a muốn về lại bàn 1 đang có khách.
  await db.query('UPDATE reservations SET arrival_at = now() WHERE id IN ($1, $2)', [a, b])
  await look(a, b)
  await login(owner)
  await rejected(() => swap(a, b), /đang có khách/)
  await db.exec('RESET ROLE')
  assert.deepEqual([await activeTables(a), await activeTables(b)], [[table2], [table1]])
})

test('chuyển một khách: chỉ đổi bàn, giữ giờ + số khách mới nhất; màn hình cũ hoặc đang xin điều chỉnh thì từ chối', async () => {
  const a = await booked(30, '12:00', [table1, table2])
  await db.query("UPDATE reservations SET arrival_at = arrival_at + interval '30 minutes', party_size = 9 WHERE id = $1", [a]) // máy khác vừa sửa
  const before = (await db.query('SELECT arrival_at, party_size FROM reservations WHERE id = $1', [a])).rows
  await login(owner)
  await move(a, [table1, table3])
  await rejected(() => move(a, [table4]), /vừa thay đổi ở máy khác/)
  await db.exec('RESET ROLE')
  assert.deepEqual(await activeTables(a), [table1, table3])
  assert.deepEqual((await db.query('SELECT arrival_at, party_size FROM reservations WHERE id = $1', [a])).rows, before)
  assert.equal((await db.query("SELECT 1 FROM reservation_events WHERE reservation_id = $1 AND note = 'Chuyển bàn tại POS'", [a])).rows.length, 1)
  await look(a)
  await db.query("UPDATE reservations SET status = 'change_requested', requested_arrival_at = arrival_at WHERE id = $1", [a])
  await login(owner)
  await rejected(() => move(a, [table4]), /xin điều chỉnh/)
  await login(staff)
  await rejected(() => move(a, [table4]), /quản lý đặt bàn/)
  await db.exec('RESET ROLE')
  await db.exec('SET LOCAL ROLE anon')
  await rejected(() => move(a, [table4]), /permission denied/)
})

test('từ chối: cùng một khách, khác ngày, chưa duyệt, đã đến, đang xin điều chỉnh, cùng bàn', async () => {
  const a = await booked(30, '12:00', [table1])
  const b = await booked(31, '18:00', [table2])
  const tomorrow = await booked(32, '12:00', [table3], 2)
  const sameTable = await booked(33, '19:30', [table1])
  const pending = (await createBooking(id(34), { arrivalAt: await localArrival(1, '18:30') })).reservation_id
  await login(owner)
  await rejected(() => swap(a, a), /hai khách đặt khác nhau/)
  await rejected(() => swap(a, null), /hai khách đặt khác nhau/)
  await rejected(() => swap(a, id(999)), /Không tìm thấy đặt bàn/)
  await rejected(() => swap(a, tomorrow), /cùng ngày/)
  await rejected(() => swap(a, pending), /chưa đến/)
  await rejected(() => swap(a, sameTable), /cùng một bàn/)
  await db.exec('RESET ROLE')
  await db.query("UPDATE reservations SET requested_arrival_at = arrival_at + interval '30 minutes' WHERE id = $1", [b])
  await login(owner)
  await rejected(() => swap(a, b), /xin điều chỉnh/)
  await db.exec('RESET ROLE')
  await db.query('UPDATE reservations SET requested_arrival_at = NULL WHERE id = $1', [b])
  await login(owner)
  await arrive(b)
  await rejected(() => swap(a, b), /chưa đến/)
})

test('quyền: nhân viên, chủ quán khác và khách không đổi được; không đổi được chéo quán', async () => {
  const a = await booked(30, '12:00', [table1])
  const b = await booked(31, '18:00', [table2])
  for (const uid of [staff, otherOwner]) {
    await login(uid)
    await rejected(() => swap(a, b), /quản lý đặt bàn/)
  }
  await db.exec('RESET ROLE')
  const foreign = (await db.query(
    'SELECT create_reservation($1, $2, $3, 2, $4, NULL, NULL, $5) AS value',
    [otherStore, 'Khách quán khác', '0900000001', await localArrival(1, '18:30'), id(32)],
  )).rows[0].value.reservation_id
  await login(owner)
  await rejected(() => swap(a, foreign), /Không tìm thấy đặt bàn/)
  await db.exec('RESET ROLE')
  await db.exec('SET LOCAL ROLE anon')
  await rejected(() => swap(a, b), /permission denied/)
})
