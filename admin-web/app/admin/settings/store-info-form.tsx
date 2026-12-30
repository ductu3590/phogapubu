'use client'

import { useState } from 'react'
import { normalizeMapsUrl } from '@/lib/maps-url'
import SquareCropper from '../menu/square-cropper'
import StoreFormBar from './store-form-bar'
import { useStoreForm } from './use-store-form'

interface Props {
  name: string
  logoUrl: string | null
  zaloOaUrl: string
  address: string
  googleMapsUrl: string
  phone: string
}

export default function StoreInfoForm({ name, logoUrl, zaloOaUrl, address, googleMapsUrl, phone }: Props) {
  const [logo, setLogo] = useState<File | null>(null)
  const { form, ...state } = useStoreForm({
    part: 'info',
    extraDirty: logo !== null,
    prepare: (fd) => {
      // Kiểm link ngay trên trình duyệt: lỗi ném từ server action bị Next thay bằng câu tiếng Anh
      // chung chung ở bản production, chủ quán sẽ không biết sửa gì. Server vẫn kiểm lại (chốt chặn).
      const maps = normalizeMapsUrl(fd.get('google_maps_url') as string | null)
      if (!maps.ok) return maps.error
      if (logo) fd.set('logo', logo)
      return null
    },
    onSaved: () => setLogo(null),
  })

  return (
    <form {...form}>
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 @lg:grid-cols-2">
          <label className="block">
            <span className="label">Tên quán *</span>
            <input name="name" required defaultValue={name} placeholder="VD: Quán Nhà Mình" className="input" />
          </label>
          <label className="block">
            <span className="label">Số điện thoại</span>
            <input name="phone" type="tel" defaultValue={phone} placeholder="VD: 0901 234 567" className="input" />
          </label>
        </div>
        <label className="block">
          <span className="label">Địa chỉ quán</span>
          <input name="address" defaultValue={address} placeholder="VD: 12 Phố Núi, TP. Lào Cai" className="input" />
        </label>
        {/* Link Google Maps — nút "Chỉ đường" trên Mini App (mig 090) */}
        <label className="block">
          <span className="label">Link Google Maps (nút Chỉ đường)</span>
          <input name="google_maps_url" defaultValue={googleMapsUrl} inputMode="url" placeholder="https://maps.app.goo.gl/…" className="input" />
          <span className="mt-1 block text-[13px] text-muted">
            Mở Google Maps → tìm quán → Chia sẻ → Sao chép đường liên kết, rồi dán vào đây. Để trống thì khách được chỉ đường theo địa chỉ ở trên.
          </span>
        </label>
        <label className="block">
          <span className="label">Link trang Zalo OA</span>
          <input name="zalo_oa_url" type="url" defaultValue={zaloOaUrl} placeholder="https://zalo.me/quannhaminh" className="input" />
          <span className="mt-1 block text-[13px] text-muted">
            Khách bấm vào tab &quot;Nhà hàng&quot; sẽ thấy nút mở trang này. Lấy tại Zalo OA Manager → Thông tin cơ bản → Link chia sẻ.
          </span>
        </label>
        <div>
          <p className="label">Logo quán (vuông 1:1)</p>
          <SquareCropper initialUrl={logoUrl} onChange={setLogo} />
          <p className="mt-1 text-[13px] text-muted">Hiện ở đầu trang menu trên Mini App của khách.</p>
        </div>
      </div>
      <StoreFormBar {...state} />
    </form>
  )
}
