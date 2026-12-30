// 169 — mẫu hoá đơn theo quán: chủ quán ghi qua save_bill_template, người vận hành của quán chỉ đọc.
// Nạp THẬT: hàm quyền của mig 029 / 045 (cắt nguyên văn từ file migration) và mig 169.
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
const s1 = id(1), s2 = id(2)
const owner = id(3), manager = id(4), cashier = id(5), staff = id(6), owner2 = id(7), admin = id(8), offOwner = id(9)

const file = async (name) => (await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
const fn = async (name, fnName) => {
  const m = (await file(name)).match(new RegExp(`create or replace function ${fnName}\\([\\s\\S]*?\\$\\$[\\s\\S]*?\\$\\$;`, 'i'))
  assert.ok(m, `không thấy ${fnName} trong ${name}`)
  return m[0]
}

async function as(user, run, role = 'authenticated') {
  await db.query("SELECT set_config('request.jwt.claim.sub', $1, false)", [user ?? ''])
  await db.exec(`SET ROLE ${role}`)
  try {
    return await run()
  } finally {
    await db.exec('RESET ROLE')
  }
}
const save = (user, layout, store = s1) => as(user, async () =>
  (await db.query('SELECT save_bill_template($1, $2::jsonb) AS r', [store, layout === null ? null : JSON.stringify(layout)])).rows[0].r)
const read = (user, store = s1) => as(user, async () =>
  (await db.query('SELECT layout, updated_by, updated_at FROM store_bill_templates WHERE store_id = $1', [store])).rows)
const stored = async (store = s1) =>
  (await db.query('SELECT layout, updated_by, updated_at FROM store_bill_templates WHERE store_id = $1', [store])).rows

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
      $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    GRANT USAGE ON SCHEMA auth TO anon, authenticated;
    GRANT USAGE ON SCHEMA public TO anon, authenticated;
    -- Supabase cấp sẵn mọi quyền cho anon/authenticated trên bảng, hàm mới: REVOKE trong mig phải gỡ được.
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;
    CREATE TABLE stores(id uuid PRIMARY KEY);
    CREATE TABLE mevo_operators(user_id uuid PRIMARY KEY, store_id uuid, role text, is_active boolean NOT NULL DEFAULT true);
  `)
  await db.exec(await fn('029_staff_active_toggle.sql', 'is_store_scoped_operator'))
  await db.exec(await fn('045_pos_confirm_order.sql', 'is_store_owner_of'))
  await db.exec(await file('169_store_bill_templates.sql'))
  await db.exec(`
    INSERT INTO stores VALUES ('${s1}'), ('${s2}');
    INSERT INTO mevo_operators VALUES
      ('${owner}', '${s1}', 'store_owner', true), ('${manager}', '${s1}', 'store_manager', true),
      ('${cashier}', '${s1}', 'store_cashier', true), ('${staff}', '${s1}', 'store_staff', true),
      ('${owner2}', '${s2}', 'store_owner', true), ('${admin}', NULL, 'mevo_superadmin', true),
      ('${offOwner}', '${s1}', 'store_owner', false);
  `)
})

after(async () => db.close())

test('chủ quán lưu, sửa, xoá mẫu của quán mình', async () => {
  assert.deepEqual(await save(owner, { version: 1 }), { ok: true })
  const [moi] = await stored()
  assert.deepEqual(moi.layout, { version: 1 })
  assert.equal(moi.updated_by, owner)

  await db.query("UPDATE store_bill_templates SET updated_at = '2000-01-01', updated_by = NULL")
  assert.deepEqual(await save(owner, { version: 1, blocks: [] }), { ok: true })
  const rows = await stored()
  assert.equal(rows.length, 1)
  assert.deepEqual(rows[0].layout, { version: 1, blocks: [] })
  assert.equal(rows[0].updated_by, owner)
  assert.ok(new Date(rows[0].updated_at).getFullYear() > 2000)

  assert.deepEqual(await save(owner, null), { ok: true })
  assert.deepEqual(await stored(), [])
  assert.deepEqual(await save(owner, null), { ok: true }) // chưa có mẫu cũng không lỗi
})

test('chỉ chủ quán đúng quán được ghi', async () => {
  await save(owner, { version: 1 })
  for (const user of [manager, cashier, staff, owner2, admin, offOwner, null]) {
    await assert.rejects(save(user, { version: 2 }), /Chỉ chủ quán/)
    await assert.rejects(save(user, null), /Chỉ chủ quán/)
  }
  await assert.rejects(save(owner, { version: 1 }, s2), /Chỉ chủ quán/)
  await assert.rejects(as(null, () => db.query('SELECT save_bill_template($1, NULL)', [s1]), 'anon'), /permission denied/)
  assert.deepEqual((await stored())[0].layout, { version: 1 })
})

test('người vận hành đọc được mẫu quán mình, không đọc được quán khác', async () => {
  await save(owner, { version: 1 })
  await save(owner2, { version: 2 }, s2)
  for (const user of [owner, manager, cashier, staff]) {
    assert.deepEqual((await read(user)).map((r) => r.layout), [{ version: 1 }])
    assert.deepEqual(await read(user, s2), [])
  }
  assert.deepEqual(await read(offOwner), [])
  await assert.rejects(as(null, () => db.query('SELECT * FROM store_bill_templates'), 'anon'), /permission denied/)
})

test('ghi thẳng vào bảng bị từ chối, kể cả chủ quán', async () => {
  await save(owner, { version: 1 })
  for (const sql of [
    `INSERT INTO store_bill_templates(store_id, layout) VALUES ('${s2}', '{}')`,
    `UPDATE store_bill_templates SET layout = '{}'`,
    'DELETE FROM store_bill_templates',
    'TRUNCATE store_bill_templates',
  ]) {
    for (const role of ['authenticated', 'anon']) await assert.rejects(as(owner, () => db.query(sql), role), /permission denied/)
  }
  assert.deepEqual((await stored())[0].layout, { version: 1 })
})

test('mẫu phải là object và nhỏ hơn 8KB', async () => {
  await save(owner, { version: 1 })
  for (const layout of [[1, 2], 'chữ', 5]) await assert.rejects(save(owner, layout), /violates check constraint/)
  await assert.rejects(as(owner, () => db.query("SELECT save_bill_template($1, 'null'::jsonb)", [s1])), /violates check constraint/)
  await assert.rejects(save(owner, { text: 'a'.repeat(9000) }), /violates check constraint/)
  assert.deepEqual((await stored())[0].layout, { version: 1 })
})

test('xoá quán thì mẫu đi theo', async () => {
  await save(owner2, { version: 2 }, s2)
  await db.query('DELETE FROM stores WHERE id = $1', [s2])
  assert.deepEqual(await stored(s2), [])
})
