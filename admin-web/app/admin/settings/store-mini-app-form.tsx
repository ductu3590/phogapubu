'use client'

import { useEffect, useMemo, useState } from 'react'
import { Switch } from '@/components/ui/switch'
import StoreFormBar from './store-form-bar'
import { useStoreForm } from './use-store-form'

interface Props {
  bannerUrl: string | null
  wifiName: string
  wifiPassword: string
  deliveryAreaNote: string
  aboutText: string
  termsOfUse: string
}

// Nén ảnh banner phía client: thu nhỏ về tối đa 1600px chiều rộng + JPEG q0.85.
// Tránh vượt giới hạn body của Server Action và giữ ảnh nhẹ khi khách tải trên mini-app.
async function compressBanner(file: File): Promise<File> {
  const url = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image()
      im.onload = () => resolve(im)
      im.onerror = () => reject(new Error('Không đọc được ảnh'))
      im.src = url
    })
    const MAX_W = 1600
    const scale = Math.min(1, MAX_W / image.width)
    const w = Math.round(image.width * scale)
    const h = Math.round(image.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.drawImage(image, 0, 0, w, h)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85),
    )
    return blob ? new File([blob], 'banner.jpg', { type: 'image/jpeg' }) : file
  } catch {
    return file
  } finally {
    URL.revokeObjectURL(url)
  }
}

export default function StoreMiniAppForm({ bannerUrl, wifiName, wifiPassword, deliveryAreaNote, aboutText, termsOfUse }: Props) {
  const [banner, setBanner] = useState<File | null>(null)
  const [removeBanner, setRemoveBanner] = useState(false)
  // Chưa có tên wifi = mặc định tắt
  const [wifiOn, setWifiOn] = useState(Boolean(wifiName.trim()))
  const preview = useMemo(() => (banner ? URL.createObjectURL(banner) : null), [banner])
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview) }, [preview])

  const { form, check, ...state } = useStoreForm({
    part: 'mini_app',
    extraDirty: banner !== null || removeBanner,
    prepare: (fd) => {
      // `required` của trình duyệt vẫn cho qua ô chỉ toàn dấu cách → kiểm thêm ở đây
      if (wifiOn && (!(fd.get('wifi_name') as string | null)?.trim() || !(fd.get('wifi_password') as string | null)?.trim())) {
        return 'Đã bật wifi thì phải nhập đủ tên và mật khẩu wifi'
      }
      if (banner) fd.set('banner', banner)
      if (removeBanner) fd.set('remove_banner', '1')
      return null
    },
    onSaved: () => { setBanner(null); setRemoveBanner(false) },
  })
  // Gạt công tắc wifi làm hai ô hiện ra hoặc biến mất: so lại sau khi đã vẽ xong.
  useEffect(check, [wifiOn, check])

  return (
    <form {...form}>
      <div className="flex flex-col gap-5">
        {/* Banner Trang chủ Mini App — thay khối nền đỏ mặc định, chỉ hiện khi khách mở app (không quét QR bàn) */}
        <div>
          <p className="label">Banner Trang chủ Mini App (tỉ lệ 16:9)</p>
          <div className="max-w-md">
            {bannerUrl && !banner && !removeBanner && (
              <div className="relative mb-2">
                <img src={bannerUrl} alt="Banner hiện tại" className="aspect-video w-full rounded-lg object-cover" />
                <button
                  type="button"
                  onClick={() => setRemoveBanner(true)}
                  className="absolute right-2 top-2 min-h-11 rounded-lg bg-black/60 px-3 text-sm font-medium text-white hover:bg-black/75"
                >
                  Xoá banner
                </button>
              </div>
            )}
            {preview && <img src={preview} alt="Banner mới" className="mb-2 aspect-video w-full rounded-lg object-cover" />}
          </div>
          {removeBanner && !banner && (
            <p className="mb-2 text-[13px] text-primary">
              Banner sẽ bị xoá khi bấm Lưu.{' '}
              <button type="button" onClick={() => setRemoveBanner(false)} className="min-h-11 underline">Hoàn tác</button>
            </p>
          )}
          <input
            type="file"
            accept="image/*"
            aria-label="Chọn ảnh banner"
            onChange={async (e) => {
              const f = e.target.files?.[0]
              if (f) {
                setRemoveBanner(false)
                setBanner(await compressBanner(f))
              } else {
                setBanner(null)
              }
            }}
            className="block w-full text-sm text-muted"
          />
          <p className="mt-1 text-[13px] text-muted">
            Hiện đầu Trang chủ khi khách mở Mini App (không quét QR). Tỉ lệ 16:9 (VD: 1280×720px). Để trống = khối màu thương hiệu.
          </p>
        </div>

        {/* Wifi — hiện ở tab "Nhà hàng" trên mini-app. Tắt = không gửi 2 ô wifi lên server → server
            ghi null → mini-app không hiện. Bật thì bắt buộc nhập đủ tên + mật khẩu. */}
        <div className="rounded-xl border border-border p-3">
          <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3">
            <span>
              <span className="block text-sm font-medium text-foreground">Hiện wifi cho khách</span>
              <span className="mt-0.5 block text-[13px] text-muted">Hiện ở tab &quot;Nhà hàng&quot; trên Mini App, khách bấm là sao chép mật khẩu.</span>
            </span>
            <Switch checked={wifiOn} onChange={(e) => setWifiOn(e.target.checked)} />
          </label>
          {wifiOn && (
            <div className="mt-3 grid gap-4 @lg:grid-cols-2">
              <label className="block">
                <span className="label">Tên wifi *</span>
                <input name="wifi_name" required defaultValue={wifiName} placeholder="VD: QuanNhaMinh_Free" className="input" />
              </label>
              <label className="block">
                <span className="label">Mật khẩu wifi *</span>
                <input name="wifi_password" required defaultValue={wifiPassword} placeholder="VD: quan2024" className="input" />
              </label>
            </div>
          )}
        </div>

        <label className="block">
          <span className="label">Phạm vi ship (hiển thị cho khách)</span>
          <input name="delivery_area_note" defaultValue={deliveryAreaNote} placeholder="VD: Ship trong bán kính ~3km khu vực TP. Lào Cai" className="input" />
          <span className="mt-1 block text-[13px] text-muted">
            Chỉ hiển thị ở tab &quot;Nhà hàng&quot; để khách tham khảo. Không tự động chặn đơn ngoài vùng.
          </span>
        </label>

        <label className="block">
          <span className="label">Ghi chú / Lời nhắn</span>
          <textarea name="about_text" defaultValue={aboutText} placeholder="VD: Cảm ơn bạn đã ghé quán! Hotline: 0901234567" rows={3} className="input resize-none" />
          <span className="mt-1 block text-[13px] text-muted">
            Hiện ở tab &quot;Nhà hàng&quot; trên Mini App. Có thể ghi lời cảm ơn, hotline, chính sách...
          </span>
        </label>

        {/* Điều khoản sử dụng — Markdown nhẹ, hiện ở tab "Nhà hàng" khi khách bấm */}
        <label className="block">
          <span className="label">Điều khoản sử dụng</span>
          <textarea
            name="terms_of_use"
            defaultValue={termsOfUse}
            placeholder={'# Điều khoản sử dụng\n\n## Đặt món\n- Khách chọn món và thanh toán ngay trên Zalo\n\n## Liên hệ\n- Hotline: 0901 234 567'}
            rows={8}
            className="input resize-none font-mono text-sm"
          />
          <span className="mt-1 block text-[13px] text-muted">
            Hiện ở tab &quot;Nhà hàng&quot; khi khách bấm &quot;Điều khoản sử dụng&quot;. Hỗ trợ Markdown nhẹ: <code># Tiêu đề</code>,{' '}
            <code>## Tiêu đề nhỏ</code>, <code>- gạch đầu dòng</code>, <code>**in đậm**</code>, <code>[chữ](link)</code>.
            Để trống = dùng mẫu điều khoản mặc định của MEVO.
          </span>
        </label>
      </div>
      <StoreFormBar {...state} />
    </form>
  )
}
