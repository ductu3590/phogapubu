'use client'

import { useState } from 'react'
import { signOut } from '@/app/(auth)/login/actions'
import { Button } from '@/components/ui/button'
import { Dialog } from '@/components/ui/dialog'
import { Field, Input } from '@/components/ui/field'
import { saveMyRealName } from '@/lib/actions/real-name'
import { NAME_MAX_LENGTH, parseRealName } from '@/lib/auth/real-name'

/** Hỏi họ tên thật, không bỏ qua được. Đặt trong layout của /admin và /staff.
 *  Chỉ xét MỘT lần lúc mở trình duyệt / tải lại trang: layout làm mới giữa ca không bật hộp lên cắt ngang việc đang làm. */
export default function RealNamePrompt({ needed, suggestion, email }: { needed: boolean; suggestion: string; email: string | null }) {
  const [open, setOpen] = useState(needed)
  const [name, setName] = useState(suggestion)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  if (!open) return null

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving) return
    const parsed = parseRealName(name, email)
    if (!parsed.ok) return setError(parsed.error)
    setSaving(true)
    setError(null)
    try {
      const res = await saveMyRealName(parsed.name)
      if (res.ok) setOpen(false)
      else setError(res.error)
    } catch {
      setError('Lỗi kết nối, thử lại sau')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      open
      dismissible={false}
      hideClose
      onClose={() => {}}
      title="Cho quán biết họ tên của bạn"
      description="Tên này hiện trên máy POS và phiếu bếp, để biết ai gọi món, ai mang món ra."
    >
      <form onSubmit={submit} className="space-y-2">
        <Field label="Họ và tên" htmlFor="real-name" error={error} required>
          <Input id="real-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={NAME_MAX_LENGTH} placeholder="Ví dụ: Nguyễn Văn An" autoComplete="name" autoFocus invalid={!!error} />
        </Field>
        <Button type="submit" variant="primary" size="touch" isLoading={saving} className="w-full">Lưu tên</Button>
      </form>
      <form action={signOut} className="mt-3 text-center">
        <button type="submit" className="min-h-11 cursor-pointer px-3 text-[13px] text-muted underline-offset-2 hover:underline">
          {email ? `Không phải ${email}? Đăng xuất` : 'Đăng xuất'}
        </button>
      </form>
    </Dialog>
  )
}
