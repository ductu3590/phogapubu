import { describe, expect, it } from 'vitest'
import { guestLabel, guestShortLabel, sessionGuest } from './session-guest'

describe('khách của bàn', () => {
  it('có tên + số khách', () => {
    const g = sessionGuest({ guest_name: ' Anh Long ', party_size: 6 })!
    expect(guestLabel(g)).toBe('Anh Long · 6 khách')
    expect(guestShortLabel(g)).toBe('Anh Long (6K)')
  })
  it('thiếu số khách thì chỉ còn tên', () => {
    const g = sessionGuest({ guest_name: 'Anh Long', party_size: null })!
    expect(guestLabel(g)).toBe('Anh Long')
    expect(guestShortLabel(g)).toBe('Anh Long')
  })
  it('khách vãng lai, tên trống, DB cũ, bàn trống: không có khách', () => {
    expect(sessionGuest({ guest_name: null, party_size: null })).toBeNull()
    expect(sessionGuest({ guest_name: '  ', party_size: 4 })).toBeNull()
    expect(sessionGuest({})).toBeNull()
    expect(sessionGuest(undefined)).toBeNull()
  })
})
