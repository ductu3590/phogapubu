// Thu phóng tab "Sơ đồ" của POS. Nhớ theo từng máy và từng quán (localStorage), không đụng DB: màn to nhỏ khác nhau thì
// mỗi máy một cỡ.

export const ZOOM_MIN = 50, ZOOM_MAX = 150, ZOOM_STEP = 10, ZOOM_DEFAULT = 100

export const floorZoomKey = (storeId: string) => `mevo:pos-floor-zoom:${storeId}`

/** Phần trăm hợp lệ gần nhất; giá trị lạ → 100. */
export function clampZoom(value: number): number {
  if (!Number.isFinite(value)) return ZOOM_DEFAULT
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(value / ZOOM_STEP) * ZOOM_STEP))
}

export function readFloorZoom(storage: Pick<Storage, 'getItem'> | undefined, storeId: string): number {
  try {
    const raw = storage?.getItem(floorZoomKey(storeId))
    return raw ? clampZoom(Number(raw)) : ZOOM_DEFAULT
  } catch {
    return ZOOM_DEFAULT
  }
}

/** Trình duyệt chặn lưu thì vẫn thu phóng được, chỉ là lần mở sau về 100%. */
export function writeFloorZoom(storage: Pick<Storage, 'setItem'> | undefined, storeId: string, zoom: number): void {
  try {
    storage?.setItem(floorZoomKey(storeId), String(zoom))
  } catch {}
}
