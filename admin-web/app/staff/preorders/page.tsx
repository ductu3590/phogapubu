import { requireStaffAreaOrRedirect } from '@/lib/auth/operator'
import StaffPreordersClient from './preorders-client'

// Dữ liệu do StaffPreordersProvider (trong layout) đọc và cập nhật.
export default async function StaffPreordersPage() {
  await requireStaffAreaOrRedirect()
  return <StaffPreordersClient />
}
