import SettingsScreen from '../../../settings/settings-screen'

// Bấm link trong ứng dụng → Cài đặt chung hiện trong hộp thoại cấu hình (vỏ ở ../layout.tsx). Cao đúng bằng thân hộp để
// danh mục bên trái đứng yên, chỉ nội dung mục cuộn.
export default function Intercepted() {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <SettingsScreen />
    </div>
  )
}
