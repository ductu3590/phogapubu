// 163–164 — mặt sàn chung: stores.table_layout_mode / table_layout_lines, pos_save_floor_canvas, và
// pos_get_floor_layout trả thêm mode, lines. Nạp THẬT: mig 048, 163, 164, operator_password_ok của mig 137 và
// bản chụp hai hàm đang chạy trên prod (prod-defs/164, đối chiếu md5). Phần còn lại là bảng, hàm giả.
import { test, before, after, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'

const pgliteModule = process.env.PGLITE_MODULE
  ? (process.env.PGLITE_MODULE.startsWith('file:') ? process.env.PGLITE_MODULE : pathToFileURL(process.env.PGLITE_MODULE).href)
  : '@electric-sql/pglite'
const { PGlite } = await import(pgliteModule)
const db = new PGlite()

const id = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`
const store = id(10), otherStore = id(11)
const owner = id(1), manager = id(2), cashier = id(3), staff = id(4), disabled = id(5), otherOwner = id(6)

const file = async (path) => (await readFile(new URL(path, import.meta.url), 'utf8')).replace(/\r\n/g, '\n')
const migration = (name) => file(`../migrations/${name}`)
const M163 = '163_floor_canvas.sql'
const M164 = '164_floor_layout_mode.sql'
const GET = 'public.pos_get_floor_layout()'
const SAVE = 'public.pos_save_floor_layout(integer,jsonb,jsonb)'
const CANVAS = 'public.pos_save_floor_canvas(integer,jsonb,jsonb,jsonb)'
const PROD = {
  [GET]: ['prod-defs/164/pos_get_floor_layout.sql', '953a23698972531e36a909fd3f1bdf4e'],
  [SAVE]: ['prod-defs/164/pos_save_floor_layout.sql', 'aecb971b1c0e406464d2a187612398d5'],
}

const value = async (text, args) => (await db.query(text, args)).rows[0].value
const definition = (sig) => value(`SELECT pg_get_functiondef('${sig}'::regprocedure) AS value`)

const areas = [{ id: id(20), name: 'VIP' }, { id: id(21), name: 'Sân' }]
const tables = [
  { id: id(30), area_id: id(20), pos_x: 0, pos_y: 0 },
  { id: id(31), area_id: id(21), pos_x: 1, pos_y: 0 },
]
const lines = [
  { dir: 'v', at: 1, from: 0, to: 199 },
  { dir: 'v', at: 11, from: 3, to: 3 },
  { dir: 'h', at: 1, from: 0, to: 11 },
  { dir: 'h', at: 199, from: 11, to: 11 },
]

const login = (uid, claims = '') => db.query(
  "SELECT set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)", [uid, claims])
// Gọi bằng đúng vai PostgREST. Lỗi thì không RESET ở đây: ROLLBACK TO SAVEPOINT của rejected() trả vai lại.
async function call(text, args, role = 'authenticated') {
  await db.exec(`SET ROLE ${role}`)
  const result = await value(text, args)
  await db.exec('RESET ROLE')
  return result
}
// Chuỗi là JSON viết sẵn (để gửi được "null", 1.0, 1e400…), còn lại thì stringify; null là NULL của SQL.
const json = (v) => (v === null ? null : typeof v === 'string' ? v : JSON.stringify(v))
const snapshot = () => call('SELECT pos_get_floor_layout() AS value')
const save = (version, { a = areas, t = tables, l = lines } = {}, role) => call(
  'SELECT pos_save_floor_canvas($1, $2::jsonb, $3::jsonb, $4::jsonb) AS value', [version, json(a), json(t), json(l)], role)
const saveOld = (version, t = tables) => call(
  'SELECT pos_save_floor_layout($1, $2::jsonb, $3::jsonb) AS value', [version, json(areas), json(t)])
// Đọc thẳng bảng: mọi thứ một lần lưu có thể đụng tới.
const state = () => value(`SELECT jsonb_build_object(
  'stores', (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM stores s),
  'areas', (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM table_areas a),
  'tables', (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM tables t)) AS value`)
async function rejected(run, error) {
  const previous = await state()
  await db.exec('SAVEPOINT bad_input')
  await assert.rejects(run, error)
  await db.exec('ROLLBACK TO SAVEPOINT bad_input')
  assert.deepEqual(await state(), previous)
}

before(async () => {
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
    -- Supabase cấp sẵn EXECUTE cho anon/authenticated trên mọi hàm mới: REVOKE trong mig phải gỡ được.
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
    CREATE TABLE stores(id uuid PRIMARY KEY);
    CREATE TABLE mevo_operators(user_id uuid PRIMARY KEY, store_id uuid, role text, is_active boolean);
    CREATE TABLE tables(id uuid PRIMARY KEY, store_id uuid REFERENCES stores(id), table_number text,
      is_active boolean DEFAULT true, pos_x smallint, pos_y smallint);
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
    CREATE PUBLICATION supabase_realtime;
  `)
  await db.exec(await migration('048_pos_table_areas.sql'))
  await db.exec("ALTER TABLE table_areas ADD COLUMN color text NOT NULL DEFAULT 'violet'") // mig 094
  const gate = (await migration('137_db_must_change_password.sql'))
    .match(/CREATE FUNCTION public\.operator_password_ok[\s\S]*?FROM PUBLIC, anon, authenticated;/)[0]
  await db.exec(gate)
  for (const [path] of Object.values(PROD)) await db.exec(await file(path))
  await db.exec(await migration(M163))
  await db.exec(await migration(M164))
})
beforeEach(async () => {
  await db.exec('BEGIN')
  await db.query('INSERT INTO stores(id) VALUES ($1), ($2)', [store, otherStore])
  for (const [user, role, shop, active] of [
    [owner, 'store_owner', store, true], [manager, 'store_manager', store, true],
    [cashier, 'store_cashier', store, true], [staff, 'store_staff', store, true],
    [disabled, 'store_owner', store, false], [otherOwner, 'store_owner', otherStore, true],
  ]) await db.query('INSERT INTO mevo_operators VALUES ($1,$2,$3,$4)', [user, shop, role, active])
  await db.query(`INSERT INTO tables(id,store_id,table_number) VALUES ($1,$3,'V1'), ($2,$3,'S1')`,
    [id(30), id(31), store])
  // Bàn của quán khác ngồi đúng ô (0,0): không được tính là chồng nhau.
  await db.query(`INSERT INTO tables(id,store_id,table_number,pos_x,pos_y) VALUES ($1,$2,'K1',0,0)`,
    [id(40), otherStore])
  await login(owner)
})
afterEach(async () => { await db.exec('ROLLBACK'); await db.exec('RESET ROLE') })
after(async () => db.close())

test('bản chụp trong prod-defs đúng là hàm đang chạy trên prod', async () => {
  for (const [sig, [path, md5]] of Object.entries(PROD)) {
    await db.exec(await file(path))
    assert.equal(createHash('md5').update(await definition(sig)).digest('hex'), md5, sig)
  }
})

test('quán chưa lưu ở màn mới: mode areas, lines rỗng', async () => {
  const initial = await snapshot()
  assert.deepEqual([initial.mode, initial.lines], ['areas', []])
})

test('chủ quán lưu và đọc lại đúng; chỉ giữ 4 khoá của vạch', async () => {
  const version = (await snapshot()).version
  const saved = await save(version, { l: [{ ...lines[0], color: 'red', extra: { a: 1 } }, ...lines.slice(1)] })
  assert.ok(saved.version > version)
  assert.equal(saved.mode, 'canvas')
  assert.deepEqual(saved.lines, lines)
  assert.deepEqual(saved.areas, areas.map((a) => ({ ...a, color: 'violet' })))
  assert.deepEqual(saved.tables.map((t) => [t.area_id, t.pos_x, t.pos_y]), tables.map((t) => [t.area_id, t.pos_x, t.pos_y]))
  assert.deepEqual(await snapshot(), saved)
  // Lưu lại với vạch rỗng là xoá hết vạch.
  assert.deepEqual((await save(saved.version, { l: [] })).lines, [])
})

test('đúng 300 vạch thì được, 301 thì không', async () => {
  const many = (n) => Array.from({ length: n }, (_, i) => ({ dir: 'h', at: 1 + (i % 199), from: Math.floor(i / 199), to: 11 }))
  const version = (await snapshot()).version
  await rejected(() => save(version, { l: many(301) }), /Vạch kẻ không hợp lệ/)
  assert.equal((await save(version, { l: many(300) })).lines.length, 300)
})

test('thu ngân, quản lý, nhân viên, chủ quán đã khoá, người lạ bị từ chối; anon không có EXECUTE', async () => {
  const version = (await snapshot()).version
  for (const user of [cashier, manager, staff, disabled, id(99), '']) {
    await login(user)
    await rejected(() => save(version), /Chỉ chủ quán được sửa sơ đồ POS/)
  }
  await login(owner)
  await rejected(() => save(version, {}, 'anon'), /permission denied/)
  const can = (role) => value('SELECT has_function_privilege($1,$2,$3) AS value', [role, CANVAS, 'EXECUTE'])
  assert.equal(await can('anon'), false)
  assert.equal(await can('authenticated'), true)
})

test('chủ quán còn phải đổi mật khẩu bị từ chối', async () => {
  const version = (await snapshot()).version
  await login(owner, JSON.stringify({ app_metadata: { must_change_password: true } }))
  await rejected(() => save(version), /Chỉ chủ quán được sửa sơ đồ POS/)
})

test('sai phiên bản không ghi gì', async () => {
  const version = (await snapshot()).version
  await rejected(() => save(version - 1), /máy khác/)
  await rejected(() => save(null), /máy khác/)
  await save(version)
  await rejected(() => save(version), /máy khác/)
})

test('hai bàn khác khu chung một ô bị từ chối, kể cả khi toạ độ gửi bằng chuỗi', async () => {
  const version = (await snapshot()).version
  for (const second of [{ pos_x: 0 }, { pos_x: '0' }, { pos_x: '0.0', pos_y: '0' }]) {
    const t = [tables[0], { ...tables[1], ...second }]
    await rejected(() => save(version, { t }), /Có hai bàn chồng nhau trên sơ đồ|Dữ liệu sơ đồ không hợp lệ/)
  }
  await rejected(() => save(version, { t: [tables[0], { ...tables[1], pos_x: 0 }] }), /Có hai bàn chồng nhau trên sơ đồ/)
})

test('bàn đã đóng nằm cùng ô không tính là chồng nhau', async () => {
  await db.query(`INSERT INTO tables(id,store_id,table_number,is_active,pos_x,pos_y) VALUES ($1,$2,'Đóng',false,0,0)`,
    [id(32), store])
  assert.equal((await save((await snapshot()).version)).mode, 'canvas')
})

test('từng kiểu vạch sai bị từ chối và không ghi gì', async () => {
  const version = (await snapshot()).version
  const v = { dir: 'v', at: 1, from: 0, to: 1 }
  const h = { dir: 'h', at: 1, from: 0, to: 1 }
  const bad = [
    null, 'null', '{}', '"v"', '1', 'true',
    [null], [1], ['v'], [[]], [[v]], [{}], [v, null],
    ...['dir', 'at', 'from', 'to'].flatMap((key) => {
      const { [key]: _, ...missing } = v
      return [[missing], [{ ...v, [key]: null }], [{ ...v, [key]: [] }], [{ ...v, [key]: {} }], [{ ...v, [key]: true }]]
    }),
    [{ ...v, dir: 'x' }], [{ ...v, dir: 'V' }], [{ ...v, dir: 1 }], [{ ...v, dir: '' }],
    [{ ...v, at: '1' }], [{ ...v, from: '0' }], [{ ...v, to: '1' }], [{ ...v, at: 'abc' }],
    [{ ...v, at: 1.5 }], [{ ...v, from: 0.5 }], [{ ...v, to: 1.5 }],
    [{ ...v, at: 0 }], [{ ...v, at: 12 }], [{ ...h, at: 0 }], [{ ...h, at: 200 }],
    [{ ...v, from: -1 }], [{ ...v, to: 200 }], [{ ...h, to: 12 }], [{ ...v, from: 2, to: 1 }],
    [{ ...v, at: 1e30 }], [{ ...v, to: 1e30 }], '[{"dir":"v","at":1,"from":0,"to":1e400}]',
    [v, v], [v, { ...v, color: 'red' }], '[{"dir":"v","at":1,"from":0,"to":1},{"dir":"v","at":1.0,"from":0,"to":1}]',
  ]
  for (const l of bad) await rejected(() => save(version, { l }), /^error: Vạch kẻ không hợp lệ$/)
})

test('khu / bàn hỏng ra lỗi tiếng Việt, không ra lỗi ép kiểu', async () => {
  const version = (await snapshot()).version
  const [first, second] = tables
  const badTables = [
    null, 'null', '{}', '1', [null], [1], ['x'], [[first]], [first, null], [{}, {}], [first],
    [{ ...first, id: 'abc' }, second], [{ ...first, id: 5 }, second], [{ ...first, area_id: 'abc' }, second],
    [{ ...first, pos_x: 'abc' }, second], [{ ...first, pos_x: [] }, second], [{ ...first, pos_x: {} }, second],
    [{ ...first, pos_x: true }, second], [{ ...first, pos_x: null }, second], [{ ...first, pos_x: 1.5 }, second],
    [{ ...first, pos_x: 1e30 }, second], [{ ...first, pos_y: 'NaN' }, second],
    [{ id: first.id, area_id: first.area_id }, second], [first, first],
  ]
  const badAreas = [null, '{}', [null], [1], [[]], [{ id: 'abc', name: 'x' }], [{ ...areas[0], id: 1 }, areas[1]]]
  const vietnamese = /^error: (Dữ liệu sơ đồ không hợp lệ|Vị trí bàn|Danh sách bàn|Danh sách khu vực|Tên khu vực|Có hai bàn)/
  for (const t of badTables) await rejected(() => save(version, { t }), vietnamese)
  for (const a of badAreas) await rejected(() => save(version, { a }), vietnamese)
})

test('lưu bằng RPC cũ sau đó không làm mất vạch và chế độ', async () => {
  const saved = await save((await snapshot()).version)
  const next = await saveOld(saved.version, [tables[0], { ...tables[1], pos_x: 5 }])
  assert.deepEqual([next.mode, next.lines], ['canvas', lines])
  assert.equal(next.tables[1].pos_x, 5)
})

test('quán khác không đổi', async () => {
  const shop = () => value(`SELECT jsonb_build_object(
    'store', (SELECT to_jsonb(s) FROM stores s WHERE id=$1),
    'tables', (SELECT jsonb_agg(to_jsonb(t)) FROM tables t WHERE store_id=$1)) AS value`, [otherStore])
  const previous = await shop()
  await save((await snapshot()).version)
  assert.deepEqual(await shop(), previous)
  await login(otherOwner)
  const other = await snapshot()
  assert.deepEqual([other.mode, other.lines], ['areas', []])
  // Chủ quán khác không lưu được bàn của quán này.
  await rejected(() => save(other.version, { a: [] }), /Vị trí bàn|Danh sách bàn/)
})

test('cột mode chỉ nhận areas hoặc canvas', async () => {
  await rejected(() => db.query("UPDATE stores SET table_layout_mode='grid' WHERE id=$1", [store]), /check/)
})

test('164 chạy lần hai thì RAISE, hàm không đổi', async () => {
  const patched = await definition(GET)
  await rejected(async () => db.exec(await migration(M164)), /mig 164: .*đã được vá/)
  assert.equal(await definition(GET), patched)
})

test('164: thân hàm lệch neo (không có hoặc có hai lần) thì RAISE, hàm không đổi', async () => {
  const original = await file(PROD[GET][0])
  const anchor = "'version', s.table_layout_version,"
  assert.ok(original.includes(anchor))
  for (const drift of ["'version',  s.table_layout_version,", `${anchor} ${anchor}`]) {
    await db.exec(original.replace(anchor, drift))
    const drifted = await definition(GET)
    await rejected(async () => db.exec(await migration(M164)), /mig 164: neo/)
    assert.equal(await definition(GET), drifted)
  }
})
