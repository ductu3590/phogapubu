// 162 — Hoá đơn (get_bills_report) hiện tên khách gõ tay (table_sessions.customer_name) giống POS.
// DB dựng bằng fixture báo cáo tài chính (chuỗi migration thật tới 125), rồi nạp THẬT: bản chụp hàm đang chạy
// (prod-defs/162, 160, 161) và mig 156, 159–162.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { openFinanceDb } from './helpers/finance-report-fixture.mjs'

let h, ids, rpc, report, seed, today, plain
const DATES = ['2026-10-20', '2026-11-20', '2026-12-01', '2026-12-02']
const before162 = {}
const file = async (path) => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
const migration = (name) => file(`../migrations/${name}`)
const M162 = '162_bills_report_customer_name.sql'
const definition = async () =>
  (await h.one("SELECT pg_get_functiondef('public.get_bills_report(uuid,date)'::regprocedure) AS d")).d

const typed = (session, name) => h.db.query('UPDATE table_sessions SET customer_name=$2 WHERE id=$1', [session, name])
const booking = (session, name, size, at = '2026-12-01 18:00+07') => h.db.query(
  `INSERT INTO reservations(id,store_id,session_id,status,customer_name,party_size,arrived_at)
   VALUES($1,$2,$3,'arrived',$4,$5,$6)`, [h.rid(), ids.store, session, name, size, at])

async function openSession() {
  await h.db.exec('RESET ROLE')
  const session = await h.session()
  const order = await h.order(session, 20000)
  return { session, order }
}
const paid = async (date, session) => (await report(date)).bills.find((b) => b.session_ids.includes(session))
const waiting = async (session) => (await report(today)).waiting.find((w) => w.key === `S:${session}`)
const listed = async (session) => (await rpc('list_open_table_sessions', ids.store)).find((s) => s.session_id === session)
const snapshotAll = async () => {
  const out = {}
  for (const d of [...DATES, today]) out[d] = await report(d)
  return out
}

let s = {}

before(async () => {
  h = await openFinanceDb()
  ;({ ids, rpc, report } = h)
  await h.apply125()
  seed = await h.seedFinance()
  await h.db.exec('RESET ROLE')
  await h.db.exec(`
    ALTER TABLE orders ADD COLUMN created_by uuid, ADD COLUMN confirmed_by uuid, ADD COLUMN rejected_by uuid;
    ALTER TABLE mevo_operators ADD COLUMN IF NOT EXISTS display_name text;
    ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS last_activity_at timestamptz, ADD COLUMN IF NOT EXISTS opened_by text,
      ADD COLUMN IF NOT EXISTS host_zalo_user_id text, ADD COLUMN IF NOT EXISTS host_device_id text;
    CREATE TABLE table_session_discount_changes(
      store_id uuid, session_id uuid, old_type text, old_value integer, new_type text, new_value integer,
      changed_by uuid, changed_at timestamptz);
    CREATE OR REPLACE FUNCTION public.expire_stale_table_sessions(p uuid) RETURNS void LANGUAGE sql AS $$ SELECT $$;
  `)
  // Bản đang chạy trên prod phải đúng là bản mà chuỗi migration dựng ra.
  assert.equal(await definition(), await file('prod-defs/162/get_bills_report.sql'))
  await h.db.exec(await file('prod-defs/162/get_bills_report.sql'))
  await h.db.exec(await file('prod-defs/160/list_open_table_sessions.sql'))
  await h.db.exec(await file('prod-defs/161/merge_session_into_tray.sql'))
  for (const name of ['156_order_caller_name.sql', '159_session_customer_info.sql',
    '160_open_sessions_customer_info.sql', '161_merge_keeps_customer_info.sql']) {
    await h.db.exec(await migration(name))
  }
  today = (await h.one('SELECT current_business_date($1)::text AS d', [ids.store])).d

  const { X, Y, Z, W } = seed.bills
  await booking(X.session, 'Đặt X', 8)
  await booking(Y.session, 'Đặt Y', 4)
  s = { X: X.session, Y: Y.session, Z: Z.session, W: W.session }
  for (const key of ['both', 'booked', 'none', 'blank']) s[key] = (await openSession()).session
  await booking(s.both, 'Đặt A', 3)
  await booking(s.booked, 'Đặt B', 5)
  await booking(s.blank, 'Đặt D', 2)

  plain = await snapshotAll()
  await typed(s.X, 'Gõ X')
  await typed(s.Z, 'Gõ Z')
  await typed(s.both, 'Gõ A')
  await typed(s.blank, '   ')
  Object.assign(before162, await snapshotAll())
  await h.db.exec('RESET ROLE')
  await h.db.exec(await migration(M162))
})

after(async () => h?.db.close())

test('bill đã thu: tên gõ tay thắng tên đặt bàn; không gõ thì như cũ', async () => {
  const name = async (session) => (await paid('2026-12-01', session)).customer_name
  assert.equal(await name(s.X), 'Gõ X')
  assert.equal(await name(s.Y), 'Đặt Y')
  assert.equal(await name(s.Z), 'Gõ Z')
  assert.equal(await name(s.W), null)
})

test('bàn đang chờ thu: tên gõ tay thắng; không gõ hoặc toàn khoảng trắng thì tên đặt bàn', async () => {
  assert.equal((await waiting(s.both)).customer_name, 'Gõ A')
  assert.equal((await waiting(s.booked)).customer_name, 'Đặt B')
  assert.equal((await waiting(s.none)).customer_name, null)
  assert.equal((await waiting(s.blank)).customer_name, 'Đặt D')
})

test('chỉ tên đổi: tiền, số khách và mọi trường khác giữ nguyên; không ai gõ tên thì giống hệt', async () => {
  const after = await snapshotAll()
  const stripped = (r) => ({
    ...r,
    bills: r.bills.map(({ customer_name, ...b }) => b),
    waiting: r.waiting.map(({ customer_name, ...w }) => w),
  })
  for (const d of [...DATES, today]) assert.deepEqual(stripped(after[d]), stripped(before162[d]), d)
  assert.equal((await paid('2026-12-01', s.X)).party_size, 8)

  await h.db.exec('RESET ROLE')
  await h.db.exec('UPDATE table_sessions SET customer_name = NULL')
  assert.deepEqual(await snapshotAll(), plain)
})

test('nhập hai mâm đã đặt bàn: POS, bàn chờ thu và bill đã thu cùng một tên', async () => {
  const src = await openSession()
  const dst = await openSession()
  await booking(src.session, 'Anh Long', 6, '2026-12-28 11:00+07')
  await booking(dst.session, 'Anh Nam', 4, '2026-12-28 11:30+07')
  await rpc('merge_session_into_tray', src.session, dst.session)
  assert.equal((await listed(dst.session)).guest_name, 'Anh Nam')
  const w = await waiting(dst.session)
  assert.deepEqual([w.customer_name, w.party_size], ['Anh Nam', 10])

  await h.db.exec('RESET ROLE')
  const r = await h.collectDebtBill([dst.session], [{ instrument: 'cash', amount: 40000 }], 40000, h.rid(), {}, ids.owner)
  assert.equal(r.ok, true)
  const bill = await paid(today, dst.session)
  assert.deepEqual([bill.customer_name, bill.party_size], ['Anh Nam', 10])
})

test('gộp bill hai bàn, chỉ bàn mở sau có tên gõ tay: báo cáo hiện tên đó', async () => {
  const first = await openSession()
  const later = await openSession()
  await h.db.query(`UPDATE table_sessions SET opened_at = now() - interval '2 hours' WHERE id = $1`, [first.session])
  await h.db.query(`UPDATE table_sessions SET opened_at = now() - interval '1 hour' WHERE id = $1`, [later.session])
  await typed(later.session, 'Gõ bàn sau')
  const r = await h.collectDebtBill([first.session, later.session], [{ instrument: 'cash', amount: 40000 }], 40000, h.rid(), {}, ids.owner)
  assert.equal(r.ok, true)
  const bill = await paid(today, later.session)
  assert.deepEqual([...bill.session_ids].sort(), [first.session, later.session].sort())
  assert.equal(bill.customer_name, 'Gõ bàn sau')
})

test('chạy 162 lần hai thì lỗi và hàm không đổi', async () => {
  await h.db.exec('RESET ROLE')
  const patched = await definition()
  await assert.rejects(h.db.exec(await migration(M162)), /mig 162/)
  assert.equal(await definition(), patched)
})

test('thân hàm prod lệch neo thì RAISE, hàm không đổi', async () => {
  const original = await file('prod-defs/162/get_bills_report.sql')
  const cases = [
    ["'customer_name', COALESCE(", "'customer_name',  COALESCE("],
    ["'customer_name', (SELECT NULLIF", "'customer_name',  (SELECT NULLIF"],
    ['WHERE r.session_id = os.id ORDER BY', 'WHERE r.session_id = os.id  ORDER BY'],
  ]
  for (const [from, to] of cases) {
    await h.db.exec('RESET ROLE')
    await h.db.exec('BEGIN')
    try {
      assert.ok(original.includes(from), from)
      await h.db.exec(original.replace(from, to))
      const drifted = await definition()
      await h.db.exec('SAVEPOINT s')
      await assert.rejects(h.db.exec(await migration(M162)), /neo/)
      await h.db.exec('ROLLBACK TO SAVEPOINT s')
      assert.equal(await definition(), drifted)
    } finally {
      await h.db.exec('ROLLBACK')
    }
  }
})
