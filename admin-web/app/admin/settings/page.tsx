import SettingsScreen from './settings-screen'

// Trang riêng: chỉ tới đây khi mở thẳng địa chỉ hoặc tải lại trang. Trong ứng dụng thì hiện ở hộp Cài đặt (@modal).
export default function SettingsPage() {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-border bg-surface px-4 py-4 md:px-6">
        <h1 className="text-xl font-bold text-foreground">Cài đặt chung</h1>
      </div>
      <SettingsScreen />
    </div>
  )
}
