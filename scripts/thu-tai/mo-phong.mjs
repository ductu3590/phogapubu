// Mô phỏng một buổi tối đông trên máy giả lập gói Free. Chạy trong container cùng mạng Docker với máy đó.
//   CACH=a  mã tối 28/12 (1124ad0): thanh gọi nhân viên 2 giây/lần qua server action (3 lượt mỗi lần)
//   CACH=b  mã trên mevo.vn sáng 29/12 (8f3028f): thanh gọi nhân viên 5 giây/lần, đọc thẳng
//   CACH=c  lớp đọc mới: tín hiệu ngắn + "có gì đổi không?" 15 giây/lần + chỉ tải phiên vừa đổi
// Phần GHI (gọi món, xác nhận, thu tiền…) và phần mở trang giống hệt nhau ở cả ba cách.
import { createHmac, randomUUID } from 'node:crypto'
import { RealtimeClient } from '@supabase/realtime-js'
const E = process.env, CACH = E.CACH, SECRET = E.SECRET
const PHA = (E.PHA ?? 'khoi_dong:60:2,gap_doi:480:2,don_dap:240:10').split(',').map((x) => { const [ten, giay, don] = x.split(':'); return { ten, giay: +giay, donPhut: +don } })
const THU = +(E.THU ?? 150) // cứ bấy nhiêu giây có một bàn thu tiền
const Q1 = '10000000-0000-0000-0000-000000000001', uid = (n) => `20000000-0000-0000-0000-00000000000${n}`
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
const jwt = (c) => { const h = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: 'supabase', iat: 1.7e9, exp: 2e9, ...c })}`; return `${h}.${createHmac('sha256', SECRET).update(h).digest('base64url')}` }
const ANON = jwt({ role: 'anon' }), DICH_VU = jwt({ role: 'service_role' }), nguoi = (n) => jwt({ role: 'authenticated', aud: 'authenticated', sub: uid(n), email: `nguoi${n}@thu.test` })
const ngu = (ms) => new Promise((r) => setTimeout(r, ms)), rnd = (a) => a[Math.floor(Math.random() * a.length)]

let pha = PHA[0].ten, chay = true
const so = {} // pha → { luot: {tên: [ms]}, loi: {}, hien: {pos:[], nv:[]}, ghi: [] , byte }
const S = () => (so[pha] ??= { luot: {}, loi: {}, hien: { pos: [], nv: [] }, byte: 0 })
async function goi(ten, tok, path, body, { loiOk } = {}) {
  const s = S(), t = performance.now()
  try {
    const r = await fetch(path.startsWith('/user') ? `http://auth:9999${path}` : `http://rest:3000${path}`, {
      method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(60_000),
      headers: { apikey: ANON, authorization: `Bearer ${tok}`, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const txt = await r.text(); s.byte += txt.length
    ;(s.luot[ten] ??= []).push(performance.now() - t)
    const data = txt ? JSON.parse(txt) : null
    if (!r.ok) { if (!loiOk) { const k = `${ten} ${r.status} ${(data?.message ?? data?.msg ?? '').slice(0, 70)}`; s.loi[k] = (s.loi[k] ?? 0) + 1 } return { error: data } }
    return { data }
  } catch (e) { (s.luot[ten] ??= []).push(performance.now() - t); const k = `${ten} ${e.name}`; s.loi[k] = (s.loi[k] ?? 0) + 1; return { error: e } }
}
const rpc = (tok, f, a, o) => goi(f, tok, `/rpc/${f}`, a, o)
const lap = (ms, f) => { const t = setInterval(() => { if (chay) f() }, ms); return () => clearInterval(t) }

// ── đo "đơn mới hiện lên màn sau bao lâu" (tính từ lúc máy chủ báo đã ghi xong) ──
const cho = new Map() // orderId → { t, pha, da:Set }
function hienPhien(may, loai, phien) { for (const [id, c] of cho) if (!c.da.has(may) && phien.some((p) => p.orders.some((o) => o.id === id))) { c.da.add(may); so[c.pha].hien[loai].push(Math.max(0, performance.now() - c.t)) } }

// ── lõi theo dõi, chép đúng nghĩa của admin-web/lib/realtime-watch.ts ──
let seq = 0
// setAuth xong mới mở kênh: cho cách cũ điều kiện TỐT NHẤT. Mở kênh khi chưa gắn phiên thì postgres_changes chạy vai anon,
// Realtime báo 'invalid column for filter store_id' và kênh im lặng dù vẫn SUBSCRIBED (đã gặp khi thử, và trên máy chủ thật).
async function noi(tok) { const c = new RealtimeClient('ws://realtime-dev.rt:4000/socket', { params: { apikey: ANON }, accessToken: async () => tok }); if (!E.KHONG_SETAUTH) await c.setAuth(tok); return c }
function theoDoi(sock, ten, nguon, tai, debounceMs, intervalMs, ngay) {
  let dangChay = false, ban = false, timer
  const xa = async () => { if (dangChay) return; dangChay = true; try { do { ban = false; await tai() } while (ban && chay) } finally { dangChay = false } }
  const lamMoi = () => { ban = true; if (debounceMs <= 0) return void xa(); clearTimeout(timer); timer = setTimeout(xa, debounceMs) }
  let ch = sock.channel(`${ten}-${++seq}`)
  for (const [table, loc] of nguon) ch = ch.on('postgres_changes', { event: '*', schema: 'public', table, ...(loc ? { filter: `store_id=eq.${Q1}` } : {}) }, lamMoi)
  ch.subscribe((st) => { trangThai[st] = (trangThai[st] ?? 0) + 1; if (st === 'SUBSCRIBED') lamMoi() })
  if (ngay) lamMoi()
  if (intervalMs) lap(intervalMs, lamMoi)
}
const trangThai = {}
const khoangDat = () => ({ p_store_id: Q1, p_recent_since: new Date(Date.now() - 864e5).toISOString(), p_future_until: new Date(Date.now() + 7 * 864e5).toISOString() })

// ── POS như mã hiện tại (a, b) ──
const manPos = [], manNv = []
async function posCu(n) {
  const tok = nguoi(n), sock = await noi(tok), may = `pos${n}`, m = { may, phien: [] }; manPos.push(m)
  theoDoi(sock, 'cashier', [['table_sessions', 1], ['orders', 1], ['session_tables']], async () => {
    const [r] = await Promise.all([rpc(tok, 'list_open_table_sessions', { p_store_id: Q1 }), rpc(tok, 'get_public_store_workflow', { p_store_id: Q1 })])
    if (r.data) { m.phien = r.data; hienPhien(may, 'pos', m.phien) } }, 0, 5000)
  theoDoi(sock, 'reservation-queue', [['reservations', 1]], () => rpc(tok, 'list_reservation_queue', khoangDat()), 100, 2000, true)
  theoDoi(sock, 'call-staff', [['service_requests', 1]], () => rpc(tok, 'list_open_service_requests', { p_store_id: Q1 }), 150, 2000, true)
  lap(5000, () => rpc(tok, 'list_reservation_preorder_queue', { p_store_id: Q1 }))
  lap(15000, () => rpc(tok, 'list_reservation_customer_calls', { p_store_id: Q1 }))
  lap(15000, () => rpc(tok, 'get_open_cash_shift', { p_store_id: Q1 }))
  lap(60000, () => rpc(tok, 'get_print_status', { p_store_id: Q1 }))
}
// ── server action: mỗi lần Next xác thực lại phiên + quyền ──
const quyen = (tok, n) => Promise.all([goi('auth/user', tok, '/user'), goi('mevo_operators', tok, `/mevo_operators?select=role,store_id,is_active&user_id=eq.${uid(n)}`)])
async function phienQuaServer(tok, n) { await quyen(tok, n); const [r] = await Promise.all([rpc(tok, 'list_open_table_sessions', { p_store_id: Q1 }), rpc(tok, 'get_public_store_workflow', { p_store_id: Q1 })]); return r }
const banDat = (tok) => rpc(tok, 'list_staff_upcoming_reserved_tables', { p_store_id: Q1 }, { loiOk: true }).then((r) => r.error?.code === 'PGRST202' ? rpc(tok, 'list_staff_upcoming_reserved_tables', {}) : r)
// Mở trang gọi món (giống nhau ở cả ba cách; phần này chưa nằm trong thiết kế)
async function moTrang(tok, n) {
  await quyen(tok, n)
  await Promise.all([goi('trang', tok, `/stores?select=payment_timing&id=eq.${Q1}`), goi('trang', tok, `/tables?select=id,table_number,area_id&store_id=eq.${Q1}&is_active=is.true`),
    goi('trang', tok, `/table_areas?select=id,name,color&store_id=eq.${Q1}`),
    goi('trang', tok, `/menu_categories?select=id,name,sort_order,menu_items(id,name,price,image_url,is_available,sort_order,variant_group_name,menu_item_toppings(topping_id),menu_item_variants(id,name,price,is_available,sort_order))&store_id=eq.${Q1}&is_active=is.true&order=sort_order`),
    goi('trang', tok, `/toppings?select=id,name,price,is_available,sort_order&store_id=eq.${Q1}`), rpc(tok, 'list_open_table_sessions', { p_store_id: Q1 }), rpc(tok, 'get_public_store_workflow', { p_store_id: Q1 }), banDat(tok),
    rpc(tok, 'get_active_menu_discounts', { p_store_id: Q1 }), goi('trang', DICH_VU, `/store_workflow_settings?select=staff_order_release_policy&store_id=eq.${Q1}`)])
}
async function nvCu(n) {
  const tok = nguoi(n), sock = await noi(tok), may = `nv${n}`, m = { may, phien: [] }; manNv.push(m)
  const goiNv = CACH === 'a' ? async () => { await quyen(tok, n); await rpc(tok, 'list_open_service_requests', { p_store_id: Q1 }) } : () => rpc(tok, 'list_open_service_requests', { p_store_id: Q1 })
  theoDoi(sock, 'call-staff', [['service_requests', 1]], goiNv, 150, CACH === 'a' ? 2000 : 5000, true)
  const tai = async () => { const r = await phienQuaServer(tok, n); if (r.data) { m.phien = r.data; hienPhien(may, 'nv', m.phien) } }
  if (n % 2) theoDoi(sock, 'staff-order', [['table_sessions', 1], ['session_tables']], async () => { await tai(); await quyen(tok, n); await banDat(tok) }, 0, 60000)
  else theoDoi(sock, 'staff-tables', [['table_sessions', 1], ['orders', 1], ['session_tables']], tai, 0, 0)
}

// ── lớp đọc mới ──
const RONG = '00000000-0000-0000-0000-000000000000'
async function mayMoi(n, loai) {
  const tok = nguoi(n), sock = await noi(tok), may = `${loai}${n}`, m = { may, phien: [], daBiet: new Set(), mat: false }; (loai === 'pos' ? manPos : manNv).push(m)
  let conTro = null, noiDuoc = false, viec = new Map(), timer, dang = false
  const hien = () => hienPhien(may, loai, m.phien)
  const taiHet = async () => {
    const t = await rpc(tok, 'pos_changes_since', { p_store_id: Q1, p_cursor: null }); if (!t.data) return
    const [r] = await Promise.all([rpc(tok, 'list_open_table_sessions', { p_store_id: Q1 }), rpc(tok, 'get_public_store_workflow', { p_store_id: Q1 })]); if (!r.data) return
    conTro = t.data.cursor; m.phien = r.data; hien()
  }
  const phu = { goi: () => rpc(tok, 'list_open_service_requests', { p_store_id: Q1 }),
    dat_ban: () => loai === 'pos' ? Promise.all([rpc(tok, 'list_reservation_queue', khoangDat()), rpc(tok, 'list_reservation_customer_calls', { p_store_id: Q1 })]) : banDat(tok),
    dat_mon: () => loai === 'pos' && rpc(tok, 'list_reservation_preorder_queue', { p_store_id: Q1 }), ca: () => loai === 'pos' && rpc(tok, 'get_open_cash_shift', { p_store_id: Q1 }),
    in: () => loai === 'pos' && rpc(tok, 'get_print_status', { p_store_id: Q1 }), so_do: () => loai === 'pos' && rpc(tok, 'pos_get_floor_layout', {}), thuc_don: () => 0 }
  const lam = async () => {
    if (dang) return; dang = true
    try { while (viec.size && chay) {
      const v = viec; viec = new Map()
      const ids = [...new Set([...v.values()].filter((c) => c.t === 'phien').map((c) => c.k))]
      const viecPhu = [...new Set([...v.values()].filter((c) => c.t !== 'phien').map((c) => c.t))]
      const [r] = await Promise.all([ids.length ? rpc(tok, 'read_open_sessions', { p_store_id: Q1, p_session_ids: ids }) : null, ...viecPhu.map((t) => phu[t]?.())])
      if (r?.data) { const bo = new Set(ids); m.phien = [...m.phien.filter((p) => !bo.has(p.session_id)), ...r.data].sort((a, b) => a.opened_at < b.opened_at ? -1 : a.opened_at > b.opened_at ? 1 : 0); hien() }
      // Đọc hỏng thì KHÔNG ghi là đã biết: lượt hỏi sau sẽ trả lại dòng đó.
      if (!r?.error) for (const i of v.keys()) m.daBiet.add(i)
    } } finally { dang = false }
  }
  const nhan = (cs) => { for (const c of cs) if (!m.daBiet.has(c.i)) viec.set(c.i, c); if (viec.size) { clearTimeout(timer); timer = setTimeout(lam, 100) } }
  const hoi = async () => {
    if (!conTro) return taiHet()
    const r = await rpc(tok, 'pos_changes_since', { p_store_id: Q1, p_cursor: conTro }); if (!r.data) return
    if (r.data.reload) return taiHet()
    nhan(r.data.changes); conTro = r.data.cursor
  }
  let ch; const nghe = () => { ch = sock.channel(`quan:${Q1}`, { config: { private: true } }).on('broadcast', { event: 'doi' }, (e) => nhan([e.payload]))
    .subscribe((st) => { trangThai[st] = (trangThai[st] ?? 0) + 1; noiDuoc = st === 'SUBSCRIBED'; if (noiDuoc) hoi() }) }
  m.dut = async () => { m.mat = true; noiDuoc = false; await sock.removeChannel(ch) }; m.lai = () => { m.mat = false; nghe() }
  nghe()
  let dem = Math.floor(Math.random() * 5); lap(3000, () => { if (!noiDuoc || ++dem % 5 === 0) hoi() })     // 15 giây; mất tín hiệu: 3 giây
  lap(60000, () => { phu.dat_ban(); if (loai === 'pos') { phu.dat_mon(); phu.in() } })                                          // việc đổi theo GIỜ, không theo dữ liệu
  lap(300000, () => { taiHet(); phu.goi(); if (loai === 'pos') { phu.ca(); phu.so_do() } })                  // lưới an toàn 5 phút
  for (const k of ['goi', 'dat_ban', 'dat_mon', 'ca', 'in', 'so_do']) phu[k]()
  m.taiHet = taiHet
}

// ── việc của quán: giống hệt nhau ở mọi cách ──
const ghi = { don: 0, xacNhan: 0, thu: 0, loi: 0 }
let ban, mon
async function goiMon(banId) {
  const nv = 3 + Math.floor(Math.random() * 6), tok = nguoi(nv), p = pha
  await quyen(tok, nv)
  const r = await rpc(tok, 'staff_create_order', { p_table_id: banId, p_items: Array.from({ length: Math.random() < 0.7 ? 1 : 2 }, () => ({ menu_item_id: rnd(mon).id, quantity: 1 })), p_payment_method: 'cash', p_client_request_id: randomUUID() })
  if (!r.data) { ghi.loi++; return }
  ghi.don++; const id = r.data.order_id; so[p] ??= S(); cho.set(id, { t: performance.now(), pha: p, da: new Set() })
  await ngu(3000 + Math.random() * 9000)
  await quyen(nguoi(2), 2); if ((await rpc(nguoi(2), 'pos_confirm_order', { p_order_id: id })).data) ghi.xacNhan++
  // in phiếu: trang /print đọc đơn
  const t = nguoi(2); await quyen(t, 2)
  await Promise.all([goi('trang_in', t, `/orders?select=*&id=eq.${id}`), goi('trang_in', t, `/order_items?select=*&order_id=eq.${id}`), rpc(t, 'get_order_caller_name', { p_order_id: id }, { loiOk: true })])
}
async function thuTien() { // một bàn về, bàn khác vào ngồi: luôn giữ 24 bàn
  const dang = manPos[0].phien.filter((p) => p.status === 'open' && p.orders.length && !p.orders.some((o) => o.status === 'pending')); if (!dang.length) return
  const p = dang[0], t = nguoi(1); await quyen(t, 1)
  const b = await rpc(t, 'get_sessions_bill', { p_session_ids: [p.session_id] }); if (!b.data) return
  const r = await rpc(t, 'collect_table_bill', { p_session_ids: [p.session_id], p_lines: [{ instrument: 'cash', amount: p.unpaid_total }], p_cash_given: p.unpaid_total, p_client_request_id: randomUUID() })
  if (r.data) { ghi.thu++; const ban2 = rnd(ban.filter((x) => !manPos[0].phien.some((q) => q.tables.some((y) => y.id === x.id)))); await goiMon(ban2.id) }
}

// ── chạy ──
const chu = nguoi(1)
ban = (await goi('chuan_bi', chu, `/tables?select=id&store_id=eq.${Q1}`)).data; mon = (await goi('chuan_bi', chu, `/menu_items?select=id&store_id=eq.${Q1}`)).data
for (const n of [1, 2]) await (CACH === 'c' ? mayMoi(n, 'pos') : posCu(n))
for (const n of [3, 4, 5, 6, 7, 8]) { await (CACH === 'c' ? mayMoi(n, 'nv') : nvCu(n)); await ngu(300) }
for (const g of [1, 2]) setTimeout(() => lap(2000, () => goi('print_agent_poll', ANON, '/rpc/print_agent_poll', { p_token: `may-in-${g}`, p_version: '0.2.0', p_printers: [] })), g * 900)
// Mỗi điện thoại mở lại trang gọi món 45 giây một lần, lệch nhau 7,5 giây (người thật không bấm cùng tích tắc)
for (const n of [3, 4, 5, 6, 7, 8]) setTimeout(() => lap(45000, () => moTrang(nguoi(n), n)), (n - 3) * 7500)
const bao = (x) => console.log(JSON.stringify(x))
const q = (a, p) => a.length ? Math.round([...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))]) : null
const vet = []
for (const P of PHA) {
  pha = P.ten; S(); bao({ moc: 'bat_dau', pha, luc: Date.now() / 1000 })
  const ket = performance.now() + P.giay * 1000; let don = 0, phut = 0
  const t0 = performance.now(), dutLuc = CACH === 'c' && pha === 'gap_doi' ? t0 + 120_000 : Infinity; let dut = 0
  while (performance.now() < ket) {
    const qua = (performance.now() - t0) / 1000
    while (don < (qua * P.donPhut) / 60) { don++; const s = manPos[0].phien.filter((x) => x.status === 'open' && x.orders.length < 20); if (s.length) void goiMon(rnd(s).tables[0].id).catch(() => ghi.loi++) }
    if (qua > (phut + 1) * THU) { phut++; void thuTien().catch(() => ghi.loi++) }
    // Thử rớt mạng: một máy POS và một điện thoại mất kênh tín hiệu 60 giây giữa pha gấp đôi.
    if (!dut && performance.now() > dutLuc) { dut = 1; await manPos[1].dut(); await manNv[0].dut() }
    if (dut === 1 && performance.now() > dutLuc + 60_000) { dut = 2; manPos[1].lai(); manNv[0].lai() }
    await ngu(200)
  }
  const s = so[pha], het = Object.values(s.luot).flat()
  bao({ moc: 'xong', pha, luc: Date.now() / 1000, luotPhut: Math.round(het.length / (P.giay / 60)), p50: q(het, .5), p95: q(het, .95), p99: q(het, .99), max: q(het, 1), cham800: het.filter((x) => x > 800).length, kbPhut: Math.round(s.byte / 1024 / (P.giay / 60)), loi: s.loi,
    theoTen: Object.fromEntries(Object.entries(s.luot).sort((a, b) => b[1].length - a[1].length).map(([k, v]) => [k, `${Math.round(v.length / (P.giay / 60))}/ph p50=${q(v, .5)} p95=${q(v, .95)}`])) })
}
// Dừng gọi món, chờ yên, rồi đối chiếu: mỗi màn phải khớp TỪNG CHỮ với bản tải đầy đủ.
await ngu(20_000)
const goc = (await rpc(chu, 'list_open_table_sessions', { p_store_id: Q1 })).data
const chuan = (a) => JSON.stringify([...a].sort((x, y) => x.session_id < y.session_id ? -1 : 1))
const sach = (m) => chuan(m.phien) === chuan(goc)
for (const [p, s] of Object.entries(so)) bao({ moc: 'don_hien', pha: p, pos: { n: s.hien.pos.length, p50: q(s.hien.pos, .5), p95: q(s.hien.pos, .95), max: q(s.hien.pos, 1) }, nv: { n: s.hien.nv.length, p50: q(s.hien.nv, .5), p95: q(s.hien.nv, .95), max: q(s.hien.nv, 1) } })
const sot = [...cho.values()].filter((c) => !c.da.has('pos1') || !c.da.has('pos2')).length
bao({ moc: 'doi_chieu', posKhop: manPos.map(sach), nvKhop: manNv.map(sach), phienMo: goc.length, donSotTrenPos: sot, ghi, trangThai })
chay = false; process.exit(0)
