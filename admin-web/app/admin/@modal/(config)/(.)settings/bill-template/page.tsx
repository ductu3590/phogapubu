import BillTemplateScreen from '../../../../settings/bill-template/bill-template-screen'

// Bấm "Sửa mẫu hoá đơn" → màn chỉnh mẫu hiện ngay trong hộp Cài đặt (vỏ ở ../../layout.tsx); lưu xong đóng hộp là về POS.
export default function Intercepted() {
  return <BillTemplateScreen inModal />
}
