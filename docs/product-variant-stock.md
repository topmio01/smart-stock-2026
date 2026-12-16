# Product Variant และ Stock Management

## โครงสร้างใหม่

- `products` เก็บข้อมูลสินค้าหลักและตัวเลือกที่ผู้ใช้มองเห็น
- `product_variants` เก็บ SKU ที่ขายจริง สี ไซซ์ ราคา และสถานะ
- `inventory_balances` ผูกกับ `variant_id` เพื่อแยกยอดตามสินค้า/สี/ไซซ์/คลัง/ล็อต/ซีเรียล
- `stock_document_items` และ `stock_movements` รองรับ `variant_id`
- สินค้าเดิมทุกตัวได้รับ Default Variant ที่ใช้ SKU เดิม จึงยังรองรับสินค้าที่ไม่มีสีหรือไซซ์

## พฤติกรรมสำคัญ

1. SKU ของ Variant ต้องไม่ซ้ำทั้งระบบ
2. สีและไซซ์ซ้ำกันภายใน Product เดียวกันไม่ได้
3. ถ้าไม่ส่ง `variantId` ระบบเลือก Default Variant (สีและไซซ์เป็นค่าว่าง)
4. Stock In/Out ใช้ transaction, row lock และ idempotency เดิมของระบบ
5. Stock movement เดิมที่เป็น append-only จะไม่ถูกแก้ไขย้อนหลังระหว่าง migration; ยอดและประวัติเดิมยังคงอยู่ ส่วนรายการใหม่จะบันทึก `variant_id`
6. Store และ Order อ่านราคา/Stock ของ Variant จากฐานข้อมูลฝั่ง server ไม่เชื่อราคาจาก browser

## API เพิ่มเติม

- `GET /api/v1/products/:productId/variants`
- `POST /api/v1/products/:productId/variants`
- `POST /api/v1/products/:productId/variants/bulk`
- `PATCH /api/v1/products/:productId/variants/:variantId`

Stock document line รองรับ `variantId` ใน Stock In/Out; ถ้าเป็นสินค้า Default-only ไม่ต้องส่งค่า

## Migration และการทดสอบ

Migration ใหม่คือ `20261216000400-product-variants` และถูกเพิ่มใน migration runner แล้ว การรัน local สำเร็จและสร้าง Default Variant ให้ข้อมูลเดิมแล้ว

ตรวจสอบที่ทำแล้ว:

- ProductVariant model/validation tests ผ่าน
- backend typecheck ผ่านก่อนการปรับ Store/Order รอบสุดท้าย
- local migration ผ่าน
- `git diff --check` ผ่าน

ข้อจำกัดที่ยังเหลือ: ยังไม่ได้ทำหน้าตาราง Variant แบบเต็มสำหรับ bulk edit ต้นทุน/ราคาทุกแถว และยังควรเพิ่ม integration test ที่ยิง API จริงสำหรับ concurrent Stock In/Out ก่อนนำขึ้น Production
