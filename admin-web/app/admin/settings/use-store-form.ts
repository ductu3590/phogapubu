'use client'

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { updateStoreSettings, type StoreSettingsPart } from '@/lib/actions/store'
import { useUnsaved } from './unsaved'

const chupChu = (form: HTMLFormElement) => JSON.stringify([...new FormData(form)].filter(([, v]) => typeof v === 'string'))

/**
 * Form thông tin quán (ô nhập không điều khiển bằng state): biết có chữ nào khác bản đã lưu không, lưu, báo kết quả.
 * Dùng onSubmit chứ không dùng action: React 19 tự trả form về giá trị cũ sau action, báo lỗi xong là mất chữ đang gõ.
 * `extraDirty` = thay đổi nằm ngoài ô nhập (ảnh mới, xoá banner). `prepare` thêm ảnh vào dữ liệu gửi, hoặc trả câu lỗi.
 */
export function useStoreForm({ part, extraDirty, prepare, onSaved }: {
  part: StoreSettingsPart
  extraDirty: boolean
  prepare: (fd: FormData) => string | null
  onSaved: () => void
}) {
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const daLuu = useRef('')
  const [textDirty, setTextDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const dirty = textDirty || extraDirty
  useUnsaved(dirty)

  useEffect(() => { if (formRef.current) daLuu.current = chupChu(formRef.current) }, [])
  const check = useCallback(() => {
    if (!formRef.current) return
    setTextDirty(chupChu(formRef.current) !== daLuu.current)
    setSaved(false)
  }, [])

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    const fd = new FormData(form)
    fd.set('part', part)
    setSaved(false)
    const loi = prepare(fd)
    setError(loi ?? '')
    if (loi) return
    const gui = chupChu(form)
    setSaving(true)
    try {
      await updateStoreSettings(fd)
      daLuu.current = gui
      setTextDirty(chupChu(form) !== gui)
      onSaved()
      setSaved(true)
      router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi khi lưu')
    } finally {
      setSaving(false)
    }
  }

  return { form: { ref: formRef, onSubmit, onChange: check, className: 'text-foreground' }, check, dirty, saving, saved, error }
}
