// Shrinks a product photo in the browser before upload so large camera files
// (often 5–15 MB) fit the server's 4 MB limit. Small files are sent untouched.
// Output is WebP, which keeps PNG transparency; JPEG is the fallback for
// browsers that cannot encode WebP. The server still re-encodes with Sharp.
const MAX_SIDE = 2000
const TARGET_BYTES = 3.5 * 1024 * 1024
const SERVER_LIMIT_BYTES = 4 * 1024 * 1024
export const PRODUCT_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const PRODUCT_IMAGE_MAX_INPUT_BYTES = 25 * 1024 * 1024

export async function prepareProductImage(file: File): Promise<File> {
  if (!PRODUCT_IMAGE_TYPES.includes(file.type)) throw new Error('รองรับเฉพาะ JPEG, PNG หรือ WebP')
  if (file.size > PRODUCT_IMAGE_MAX_INPUT_BYTES) throw new Error('ไฟล์ใหญ่เกิน 25 MB')

  const image = await loadImage(file)
  const width = 'naturalWidth' in image ? image.naturalWidth : image.width
  const height = 'naturalHeight' in image ? image.naturalHeight : image.height
  // Already small enough: keep the original bytes and quality.
  if (file.size <= SERVER_LIMIT_BYTES && Math.max(width, height) <= MAX_SIDE) { closeImage(image); return file }

  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) { closeImage(image); throw new Error('เบราว์เซอร์นี้ย่อรูปไม่ได้') }
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  closeImage(image)

  const baseName = file.name.replace(/\.[^.]+$/, '') || 'product-image'
  for (const type of ['image/webp', 'image/jpeg']) {
    for (const quality of [0.9, 0.82, 0.72, 0.6]) {
      const blob = await toBlob(canvas, type, quality)
      // Some browsers silently return PNG when WebP is unsupported; skip those.
      if (!blob || blob.type !== type) break
      if (blob.size <= TARGET_BYTES) return new File([blob], `${baseName}.${type === 'image/webp' ? 'webp' : 'jpg'}`, { type, lastModified: Date.now() })
    }
  }
  throw new Error('ย่อรูปให้เหลือไม่เกิน 4 MB ไม่สำเร็จ')
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality))
}

function closeImage(image: ImageBitmap | HTMLImageElement) {
  if ('close' in image && typeof image.close === 'function') image.close()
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
      image.onerror = () => reject(new Error('อ่านไฟล์รูปไม่ได้'))
      image.src = url
    })
  } finally { URL.revokeObjectURL(url) }
}
