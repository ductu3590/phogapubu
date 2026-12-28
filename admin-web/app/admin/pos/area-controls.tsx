'use client'

import { useState } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input, Select } from '@/components/ui/field'
import { cn } from '@/lib/utils'
import { areaColorClasses } from '@/lib/area-colors'
import { areaTabs } from '@/lib/area-layout'
import { byTableName } from '@/lib/table-layout'
import type { FloorController } from './use-floor-layout'

/** Khu vực trong màn Xếp bàn: chọn khu để đổi tên, tạo khu, phân bàn vào khu. Gọn một hàng để dành chỗ cho mặt sàn. */
export default function AreaControls({ floor }: { floor: FloorController }) {
  const [name, setName] = useState('')
  const [assigning, setAssigning] = useState(false)
  return (
    <fieldset disabled={floor.saving} className="space-y-3 border-b border-border bg-surface px-4 py-2 md:px-5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex max-w-full gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="Khu vực">
          {areaTabs(floor.draft.areas, floor.draft.tables).map(area => {
            const isActive = floor.areaId === area.id
            return (
              <button
                key={area.id ?? 'none'}
                type="button"
                aria-pressed={isActive}
                onClick={() => floor.setAreaId(area.id)}
                className={cn(
                  'inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-colors',
                  isActive ? 'bg-primary-light text-primary' : 'text-foreground/70 hover:bg-foreground/5 hover:text-foreground',
                )}
              >
                {area.id && <span className={cn('size-2 shrink-0 rounded-full', areaColorClasses(area.color).dot)} aria-hidden />}
                {area.name}
                <span className={cn('text-[13px] font-normal tabular', isActive ? 'text-primary' : 'text-muted')}>
                  {floor.draft.tables.filter(t => t.area_id === area.id).length}
                </span>
              </button>
            )
          })}
        </div>
        {floor.areaId && <RenameArea key={floor.areaId + floor.draft.areas.find(a => a.id === floor.areaId)?.name} floor={floor} />}
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); if (floor.rename(null, name)) setName('') }}>
          <Input aria-label="Tên khu vực mới" placeholder="Ví dụ: Tầng 1" maxLength={60} required value={name} onChange={e => setName(e.target.value)} className="w-36" />
          <Button type="submit" icon={<Plus />}>Tạo khu vực</Button>
        </form>
        <Button aria-expanded={assigning} icon={<ChevronDown className={cn('transition-transform', assigning && 'rotate-180')} />} onClick={() => setAssigning(v => !v)}>
          Phân bàn vào khu vực
        </Button>
      </div>
      {assigning && (
        <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto rounded-xl border border-border p-3 sm:grid-cols-2 xl:grid-cols-3">
          {[...floor.draft.tables].sort(byTableName).map(table => (
            <label key={table.id} className="flex items-center justify-between gap-2 text-sm text-foreground">
              <span className="truncate">{table.table_number}</span>
              <div className="w-40 shrink-0">
                <Select aria-label={`Khu vực của ${table.table_number}`} value={table.area_id ?? ''}
                  onChange={e => floor.transfer(table.id, e.target.value || null)}>
                  <option value="">Chưa phân khu</option>
                  {floor.draft.areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Select>
              </div>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  )
}

function RenameArea({ floor }: { floor: FloorController }) {
  const [name, setName] = useState(floor.draft.areas.find(a => a.id === floor.areaId)?.name ?? '')
  return <form className="flex gap-2" onSubmit={e => { e.preventDefault(); floor.rename(floor.areaId, name) }}>
    <Input aria-label="Đổi tên khu vực đang chọn" maxLength={60} required value={name} onChange={e => setName(e.target.value)} className="w-36" />
    <Button type="submit">Đổi tên</Button>
  </form>
}
