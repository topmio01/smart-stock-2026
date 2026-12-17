// Thai phone helpers. The server may store numbers in international form
// (66812345678 / +66 81 234 5678); customers and staff expect the local 0-prefixed form.

/** Digits in local form: 66812345678 → 0812345678. Returns '' for empty input. */
export function localPhone(value?: string | null): string {
  let digits = String(value ?? '').replace(/\D/g, '')
  if (digits.startsWith('66') && (digits.length === 11 || digits.length === 10)) digits = `0${digits.slice(2)}`
  return digits
}

/** Display form: 0812345678 → 081-234-5678, 021234567 → 02-123-4567. Unknown shapes are returned as given. */
export function formatPhone(value?: string | null): string {
  const d = localPhone(value)
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`
  if (d.length === 9) return `${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`
  return d || String(value ?? '')
}

/** tel: link target in local form. */
export const telHref = (value?: string | null) => `tel:${localPhone(value)}`
