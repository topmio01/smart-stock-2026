export function formatCurrency(value: string | number | null | undefined, locale: 'th' | 'en' = 'th') {
  const amount = Number(value ?? 0)
  return new Intl.NumberFormat(locale === 'th' ? 'th-TH' : 'en-US', { style: 'currency', currency: 'THB', maximumFractionDigits: 2 }).format(Number.isFinite(amount) ? amount : 0)
}

export function formatNumber(value: string | number | null | undefined, locale: 'th' | 'en' = 'th') {
  const amount = Number(value ?? 0)
  return new Intl.NumberFormat(locale === 'th' ? 'th-TH' : 'en-US', { maximumFractionDigits: 2 }).format(Number.isFinite(amount) ? amount : 0)
}

export function formatBangkokDate(value: string | Date | null | undefined, locale: 'th' | 'en' = 'th') {
  if (!value) return '\u2014'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '\u2014'
  return new Intl.DateTimeFormat(locale === 'th' ? 'th-TH' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok' }).format(date)
}

export function formatBangkokDay(value: string | Date, locale: 'th' | 'en' = 'th') {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '\u2014'
  return new Intl.DateTimeFormat(locale === 'th' ? 'th-TH' : 'en-GB', { day: '2-digit', month: 'short', timeZone: 'Asia/Bangkok' }).format(date)
}
