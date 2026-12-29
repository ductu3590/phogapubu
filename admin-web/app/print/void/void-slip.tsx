'use client'

import type { VoidSlipData } from '@/lib/print/load-void-slip'
import { useAutoPrint } from '@/lib/print/use-auto-print'
import { SlipStyles } from '../order/print-order'

const gio = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  })

// Phiếu cầm xuống bếp để báo dừng món: chữ to, KHÔNG in tiền.
export function VoidSlip({ slip, reprint = false, stationName }: {
  slip: VoidSlipData
  reprint?: boolean
  stationName?: string | null
}) {
  return (
    <div className="lien">
      <p className="tieude">{['HUỶ MÓN', reprint && 'IN LẠI', stationName].filter(Boolean).join(' · ')}</p>
      <p className="ban">{slip.tableLabel}</p>
      <p>{gio(slip.at)}</p>
      <hr />
      <p className="to" style={{ overflowWrap: 'anywhere' }}>{`${slip.itemName} ×${slip.quantity}`}</p>
      {slip.toppings.length > 0 && <div style={{ paddingLeft: 8 }}>{`+ ${slip.toppings.join(', ')}`}</div>}
      <hr />
      <div style={{ overflowWrap: 'anywhere' }}>
        {slip.reason && <p>{`Lý do: ${slip.reason}`}</p>}
        {slip.requestedByName && <p>{`Người xin: ${slip.requestedByName}`}</p>}
        {slip.decidedByName && <p>{`Người duyệt: ${slip.decidedByName}`}</p>}
      </div>
    </div>
  )
}

export default function PrintVoid({ slip, reprint = false }: { slip: VoidSlipData; reprint?: boolean }) {
  useAutoPrint()

  return (
    <>
      <SlipStyles />
      <VoidSlip slip={slip} reprint={reprint} />
    </>
  )
}
