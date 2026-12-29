'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { openAuthedChannel } from '@/lib/realtime-auth'
import { createClient } from '@/lib/supabase/client'
import { saveFloorCanvas, type FloorResult } from '@/lib/actions/floor-layout'
import { readFloorLayout } from '@/lib/pos-browser-reads'
import { layoutByArea, pickAreaId, type FloorDraft, type FloorLine, type FloorSnapshot } from '@/lib/area-layout'
import { addLine, arrangeDraft, FLOOR_READ_NETWORK_ERROR, FLOOR_SAVE_UNSURE, LINES_MAX, moveOnCanvas, placeOnCanvas, removeLine } from '@/lib/floor-canvas'

const toDraft = (snapshot: FloorSnapshot): FloorDraft => ({
  ...snapshot, tables: snapshot.mode === 'canvas' ? placeOnCanvas(snapshot.tables) : layoutByArea(snapshot.tables),
})
const firstArea = (snapshot: FloorSnapshot | null) => snapshot ? pickAreaId(null, snapshot) : null

const TOO_MANY_LINES = `Tối đa ${LINES_MAX} vạch.`
const BAD_AREA_NAME = 'Tên khu vực phải có 1–60 ký tự và không trùng nhau.'
const TOO_MANY_AREAS = 'Tối đa 100 khu vực.'
/** Sửa tiếp thì chỉ câu báo của chính bản nháp hết đúng; câu của lần lưu ("Chưa xác nhận…") phải ở lại. */
const withoutDraftError = (error: string | null) =>
  error === TOO_MANY_LINES || error === BAD_AREA_NAME || error === TOO_MANY_AREAS ? null : error

/** Lời gọi ném (mất mạng, phiên đăng nhập hỏng) thành kết quả có câu báo: đã nói cho người dùng nên chỉ console.warn. */
async function settle(call: () => Promise<FloorResult>, lost: string): Promise<FloorResult> {
  try {
    return await call()
  } catch (cause) {
    console.warn('[sơ đồ bàn]', lost, cause)
    return { ok: false, error: lost }
  }
}

export function useFloorLayout(storeId: string, initial: FloorSnapshot | null, initialError: string | null) {
  const [draft, setDraft] = useState<FloorDraft>(() => initial ? toDraft(initial) : { version: 0, mode: 'areas', lines: [], areas: [], tables: [] })
  const [arrange, setArrange] = useState(false)
  const [saving, setSaving] = useState(false)
  const [areaId, setAreaId] = useState<string | null>(() => firstArea(initial))
  const [error, setError] = useState(initialError)
  const [notice, setNotice] = useState<string | null>(null)
  const [ready, setReady] = useState(initial !== null)
  const saved = useRef(initial)
  const editing = useRef(false)
  const locked = useRef(false)
  const request = useRef(0)
  const browser = useRef(createClient())

  const accept = useCallback((snapshot: FloorSnapshot) => {
    saved.current = snapshot
    setDraft(toDraft(snapshot))
    setReady(true)
    setAreaId(id => pickAreaId(id, snapshot))
    setError(null)
  }, [])

  const refresh = useCallback(async () => {
    const ticket = ++request.current
    // Đọc thẳng từ trình duyệt, không qua server action: server action chặn hàng đợi điều hướng
    // của Next (mở hộp thoại cấu hình trên POS bị chờ). RPC tự xác định quán theo người đăng nhập.
    const result = await settle(() => readFloorLayout(browser.current), FLOOR_READ_NETWORK_ERROR)
    if (ticket !== request.current || locked.current) return
    // Đang xếp bàn: đọc nền hỏng không được đè câu báo của lần lưu ("Chưa xác nhận…").
    if (!result.ok) { setError(prev => (editing.current && prev) || result.error); return }
    if (editing.current) {
      if (JSON.stringify(result.snapshot) !== JSON.stringify(saved.current)) {
        setNotice('Sơ đồ hoặc danh sách bàn đã thay đổi trên máy khác. Hủy chỉnh sửa để tải bản mới.')
      }
      return // Sự kiện realtime không được ghi đè bản nháp đang kéo.
    }
    accept(result.snapshot)
  }, [accept])

  useEffect(() => {
    const client = createClient()
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = () => { clearTimeout(timer); timer = setTimeout(() => void refresh(), 150) }
    const closeChannel = openAuthedChannel(client, () => client.channel(`floor-layout-${storeId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'stores', filter: `id=eq.${storeId}` }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tables', filter: `store_id=eq.${storeId}` }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'table_areas', filter: `store_id=eq.${storeId}` }, schedule)
      .subscribe(status => { if (status === 'SUBSCRIBED') schedule() }))
    const focus = () => void refresh()
    const invalidateRequests = () => { ++request.current }
    window.addEventListener('focus', focus)
    return () => {
      invalidateRequests()
      clearTimeout(timer)
      window.removeEventListener('focus', focus)
      closeChannel()
    }
  }, [storeId, refresh])

  useEffect(() => {
    if (!arrange) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [arrange])

  /** Vào màn Xếp bàn. Hỏng thì màn gọi phải báo (vẫn đang ở màn bán hàng); null = đang bận, không làm gì. */
  const begin = async (): Promise<FloorResult | null> => {
    if (locked.current) return null
    locked.current = true
    ++request.current
    setSaving(true)
    try {
      const result = await settle(() => readFloorLayout(browser.current), 'Không mở được màn Xếp bàn. Kiểm tra mạng rồi thử lại.')
      if (!result.ok) return result
      accept(result.snapshot)
      setDraft(arrangeDraft(result.snapshot))
      editing.current = true
      setArrange(true)
      setNotice(null)
      return result
    } finally { locked.current = false; setSaving(false) }
  }

  const cancel = () => {
    if (locked.current) return
    ++request.current
    editing.current = false
    setArrange(false)
    setNotice(null)
    if (saved.current) accept(saved.current)
    void refresh()
  }

  /** Lưu xong thì về màn bán hàng, màn gọi báo thành công. Hỏng thì ở lại, giữ bản nháp, lỗi hiện ngay trong màn xếp. */
  const save = async (): Promise<FloorResult | null> => {
    if (locked.current || !editing.current) return null
    locked.current = true
    ++request.current
    setSaving(true)
    setError(null)
    try {
      const result = await settle(() => saveFloorCanvas({
        version: draft.version,
        areas: draft.areas,
        lines: draft.lines,
        tables: draft.tables.map(t => ({ ...t, pos_x: t.x, pos_y: t.y })),
      }), FLOOR_SAVE_UNSURE)
      if (!result.ok) { setError(result.error); return result }
      ++request.current
      accept(result.snapshot)
      editing.current = false
      setArrange(false)
      setNotice(null)
      return result
    } finally { locked.current = false; setSaving(false) }
  }

  const rename = (id: string | null, name: string): boolean => {
    if (locked.current || !editing.current) return false
    const clean = name.trim()
    if (!clean || clean.length > 60 || draft.areas.some(a => a.id !== id && a.name.toLocaleLowerCase('vi') === clean.toLocaleLowerCase('vi'))) {
      setError(BAD_AREA_NAME)
      return false
    }
    if (!id && draft.areas.length >= 100) { setError(TOO_MANY_AREAS); return false }
    const nextId = id ?? crypto.randomUUID()
    setDraft(prev => ({ ...prev, areas: id ? prev.areas.map(a => a.id === id ? { ...a, name: clean } : a) : [...prev.areas, { id: nextId, name: clean }] }))
    setAreaId(nextId)
    setError(withoutDraftError)
    return true
  }

  return {
    draft, arrange, saving, ready, areaId, setAreaId, error, notice, begin, cancel, save, refresh, rename,
    move: (id: string, x: number, y: number) => {
      if (locked.current || !editing.current) return
      setDraft(prev => ({ ...prev, tables: moveOnCanvas(prev.tables, id, x, y) }))
    },
    transfer: (id: string, destination: string | null) => {
      if (locked.current || !editing.current) return
      // Chỉ đổi khu; bàn đứng yên chỗ cũ trên mặt sàn.
      setDraft(prev => ({ ...prev, tables: prev.tables.map(t => t.id === id ? { ...t, area_id: destination } : t) }))
    },
    addLine: (line: FloorLine) => {
      if (locked.current || !editing.current) return
      const lines = addLine(draft.lines, line)
      if (lines.length > LINES_MAX) { setError(TOO_MANY_LINES); return }
      setDraft(prev => ({ ...prev, lines }))
    },
    removeLine: (line: FloorLine) => {
      if (locked.current || !editing.current) return
      setError(withoutDraftError)
      setDraft(prev => ({ ...prev, lines: removeLine(prev.lines, line) }))
    },
    clearLines: () => {
      if (locked.current || !editing.current) return
      setError(withoutDraftError)
      setDraft(prev => ({ ...prev, lines: [] }))
    },
  }
}

export type FloorController = ReturnType<typeof useFloorLayout>
