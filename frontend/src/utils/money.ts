// One money format for the whole app.
// - Rounds to satang first, so 59.7 * 3 never shows as ฿179.10000000001.
// - Storefront ("auto"): ฿299 for whole baht, ฿299.50 when there are satang.
// - Admin / documents ("fixed"): always 2 decimals, ฿299.00, so columns line up.
export type MoneyStyle = 'auto' | 'fixed'

export function toSatang(value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? Math.round(n * 100) : 0
}

export function money(value: unknown, style: MoneyStyle = 'auto'): string {
  const satang = toSatang(value)
  const digits = style === 'fixed' || satang % 100 !== 0 ? 2 : 0
  const sign = satang < 0 ? '-' : ''
  return `${sign}฿${(Math.abs(satang) / 100).toLocaleString('th-TH', { minimumFractionDigits: digits, maximumFractionDigits: 2 })}`
}

/** Admin tables, labels, reports: always 2 decimals. */
export const moneyFixed = (value: unknown) => money(value, 'fixed')

/** unit price × quantity without floating-point drift. */
export const lineTotal = (price: unknown, quantity: unknown) => (toSatang(price) * Math.round(Number(quantity ?? 0))) / 100

/** Price range like "฿290 – ฿390", or a single price when all equal. */
export function moneyRange(values: unknown[]): string {
  const list = values.map(toSatang)
  if (!list.length) return money(0)
  const min = Math.min(...list); const max = Math.max(...list)
  return min === max ? money(min / 100) : `${money(min / 100)} – ${money(max / 100)}`
}

/** Thai thousands separator for counts: 1234 → "1,234". */
export const count = (value: unknown) => Math.round(Number(value ?? 0)).toLocaleString('th-TH')
