// Shrinks a payment slip in the browser before upload. Phone photos are often
// 5–12 MB; once base64-encoded they exceed the API's 10 MB JSON limit.
// Re-encoding to JPEG at max 1600 px keeps slips readable at ~150–400 KB.
const MAX_SIDE = 1600
const MAX_DATA_URL_LENGTH = 1_500_000
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export const SLIP_MAX_INPUT_BYTES = 20 * 1024 * 1024

export async function compressSlip(file: File): Promise<string> {
  if (!ALLOWED_TYPES.includes(file.type)) throw new Error('กรุณาเลือกไฟล์รูปภาพ JPG, PNG หรือ WebP เท่านั้น')
  if (file.size > SLIP_MAX_INPUT_BYTES) throw new Error('ไฟล์รูปใหญ่เกินไป (สูงสุด 20 MB)')

  const bitmap = await loadImage(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const width = Math.max(1, Math.round(bitmap.width * scale))
  const height = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width; canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('เบราว์เซอร์นี้ไม่รองรับการย่อรูป')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  context.drawImage(bitmap, 0, 0, width, height)
  if ('close' in bitmap && typeof bitmap.close === 'function') bitmap.close()

  for (const quality of [0.85, 0.75, 0.6, 0.45]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality)
    if (dataUrl.length <= MAX_DATA_URL_LENGTH) return dataUrl
  }
  throw new Error('ย่อรูปสลิปไม่สำเร็จ กรุณาครอปรูปให้เหลือเฉพาะสลิปแล้วลองใหม่')
}

async function loadImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions) } catch { /* fall back to <img> */ }
  }
  const url = URL.createObjectURL(file)
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error('อ่านไฟล์รูปไม่ได้ กรุณาเลือกรูปใหม่'))
      image.src = url
    })
  } finally { URL.revokeObjectURL(url) }
}
