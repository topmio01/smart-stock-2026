// Sender details printed on shipping labels. Set these in frontend/.env, e.g.
// VITE_STORE_SENDER_NAME="JEFFB STORE" VITE_STORE_SENDER_PHONE="0812345678"
// VITE_STORE_SENDER_ADDRESS="123 ถ.สุขุมวิท แขวงคลองเตย เขตคลองเตย กรุงเทพฯ 10110"
const env = import.meta.env as Record<string, string | undefined>
export const storeSender = {
  name: env.VITE_STORE_SENDER_NAME || 'JEFFB STORE',
  phone: env.VITE_STORE_SENDER_PHONE || '',
  address: env.VITE_STORE_SENDER_ADDRESS || 'กรุณาตั้งค่าที่อยู่ผู้ส่งใน VITE_STORE_SENDER_ADDRESS',
  carrier: env.VITE_STORE_CARRIER || 'EMS',
}
