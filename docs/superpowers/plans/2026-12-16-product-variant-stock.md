# Product Variant and Stock Management Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เปลี่ยนระบบ Product และ Stock ให้รองรับสี/ไซซ์แบบ Variant แยก SKU และ Stock ต่อ Variant โดยรักษาข้อมูลและประวัติเดิม

**Architecture:** ใช้ Product เป็นสินค้าหลัก และ ProductVariant เป็น SKU ที่จับคู่สี/ไซซ์ โดยสินค้าที่ไม่มีตัวเลือกจะมี Default Variant อัตโนมัติ ทุกการรับเข้า เบิกออก ปรับยอด และ Order จะอ้างอิง Variant เดียวกัน ส่วนยอด Product เป็นผลรวมจาก Variant/Inventory Balance

**Tech Stack:** Vue 3 + TypeScript + Ant Design Vue + Pinia, Express + Sequelize + MySQL, Docker Compose

**Spec:** ข้อกำหนด Product Management และ Stock Management ที่ผู้ใช้ส่งในบทสนทนานี้

## Global Constraints

- รักษาข้อมูลสินค้าและประวัติ Stock เดิมทั้งหมด
- ทุกการเปลี่ยน Stock ต้องอยู่ใน Database Transaction และสร้าง Stock Movement
- SKU ต้องไม่ซ้ำทั้งระบบ และสี/ไซซ์ซ้ำกันไม่ได้ภายใน Product เดียวกัน
- สินค้าทั้ง 4 รูปแบบต้องใช้งานได้: ไม่มีตัวเลือก, สีอย่างเดียว, ไซซ์อย่างเดียว, สีและไซซ์
- ไม่ลบหรือแก้ Production โดยไม่ได้รับอนุมัติ
- ใช้ Design System เดิม และข้อความภาษาไทยที่เข้าใจง่าย
- API ต้องตรวจ Authentication, Authorization, Warehouse Access และป้องกัน Stock ติดลบ/ตัดซ้ำ

## Review Focus

- Migration เดิมที่มี Inventory Balance จะต้องสร้าง Default Variant โดยไม่เปลี่ยนยอด
- การสร้าง Variant ซ้ำต้องตอบ 409 และไม่สร้าง Product/Stock ค้าง
- Stock In/Out พร้อมกันหลายรายการต้องใช้ row lock และไม่ทำให้ยอดติดลบ
- สินค้าที่ไม่มีสี/ไซซ์ต้องเลือกและสั่งซื้อได้โดยไม่ต้องเลือกตัวเลือก
- Order ที่มีสี/ไซซ์ต้องตัดยอด Variant ที่ถูกต้องเท่านั้น

### Task 1: Schema and data migration

**Files:**
- Create: `backend/src/migrations/20261216000400-product-variants.ts`
- Modify: `backend/src/migrations/runner.ts`
- Modify: `backend/src/models/index.ts`
- Test: `backend/src/tests/integration/product-variants-migration.test.ts`

- [ ] เพิ่ม `product_variants` พร้อม Product FK, SKU unique, color, size, price override, status
- [ ] เพิ่ม `variant_id` ใน inventory balances, stock document items, stock movements และ order items
- [ ] ปรับ unique inventory dimension ให้รวม variant_id
- [ ] สร้าง Default Variant ให้ Product เดิมทุกตัว โดยใช้ SKU เดิมและย้ายยอด/ประวัติให้ไม่เปลี่ยน
- [ ] ตรวจยอดรวมก่อนและหลัง migration และทดสอบ migration ซ้ำแบบ idempotent

### Task 2: Product Variant API and validation

**Files:**
- Create: `backend/src/routes/product-variants.routes.ts`
- Create: `backend/src/controllers/product-variants.controller.ts`
- Create: `backend/src/validators/product-variants.validators.ts`
- Modify: `backend/src/routes/index.ts`
- Modify: `backend/src/controllers/products.controller.ts`
- Modify: `backend/src/validators/products.validators.ts`
- Test: `backend/src/tests/integration/product-variants-api.test.ts`

- [ ] เพิ่ม create/list/update/deactivate variants ภายใต้ Product
- [ ] เพิ่ม bulk create จาก color/size matrix และ bulk update ราคา
- [ ] ตรวจ duplicate SKU และ duplicate color+size ด้วย transaction/unique constraint
- [ ] คืนค่า variant stock รวมและ stock แยกคลังใน API
- [ ] จำกัด create/update ตาม `products.create` และ `products.update`

### Task 3: Stock service integration

**Files:**
- Modify: `backend/src/services/inventory.service.ts`
- Modify: `backend/src/validators/inventory.validators.ts`
- Modify: `backend/src/controllers/products.controller.ts`
- Test: `backend/src/tests/unit/product-variant-stock.test.ts`
- Test: `backend/src/tests/integration/inventory-variants-api.test.ts`

- [ ] ให้ Stock In เลือก variantId และตรวจว่า Variant เป็นของ Product เดียวกัน
- [ ] ให้ Stock Out/Adjustment ใช้ variantId และ lock balance ของ Variant
- [ ] ป้องกันยอดติดลบและ duplicate movement ด้วย transaction/idempotency
- [ ] คำนวณ Product stock รวมจาก Variant balances
- [ ] ให้ low-stock/out-of-stock ใช้ยอดรวมและแสดงยอด Variant

### Task 4: Order/store integration

**Files:**
- Modify: `backend/src/routes/store-products.routes.ts`
- Modify: `backend/src/routes/orders.routes.ts`
- Modify: `frontend/src/types/api.ts`
- Modify: `frontend/src/stores/storeCart.ts`
- Modify: `frontend/src/views/StoreProductDetailView.vue`
- Modify: `frontend/src/views/StoreCheckoutView.vue`
- Modify: `frontend/src/views/OrdersView.vue`
- Test: `backend/src/tests/integration/store-variant-order.test.ts`

- [ ] Public product API คืน variants/options และ stock ต่อ Variant
- [ ] หน้า Store บังคับเลือกเฉพาะตัวเลือกที่ Product มี
- [ ] Cart แยกรายการด้วย variantId
- [ ] Order บันทึก variantId/color/size และตรวจราคา/Stock จาก Database ฝั่ง Server
- [ ] ป้องกันการสั่ง Variant หมดหรือสั่งซ้ำจนยอดติดลบ

### Task 5: Product create/edit UX

**Files:**
- Modify: `frontend/src/views/ProductsView.vue`
- Create: `frontend/src/components/ProductVariantEditor.vue`
- Create: `frontend/src/product-variants.css`
- Modify: `frontend/src/main.ts`
- Test: `frontend/src/tests/product-variant-editor.test.ts`

- [ ] จัดฟอร์มหน้าเดียวเป็น General Information, Options และ Variant Matrix
- [ ] รองรับ 4 รูปแบบสินค้าโดยไม่บังคับเลือกสี/ไซซ์
- [ ] เพิ่มสี/ไซซ์ inline และสร้าง matrix อัตโนมัติ
- [ ] แก้ SKU, ราคา, ต้นทุน และ Stock ต่อ Variant
- [ ] เพิ่ม bulk edit ราคา/Stock และ validation ภาษาไทย
- [ ] รองรับ Desktop, Tablet และ Mobile

### Task 6: Stock UI simplification

**Files:**
- Modify: `frontend/src/views/DocumentsView.vue`
- Create: `frontend/src/views/StockOverviewView.vue`
- Modify: `frontend/src/router/index.ts`
- Modify: `frontend/src/layouts/AppLayout.vue`
- Modify: `frontend/src/utils/i18n.ts`
- Test: `frontend/src/tests/stock-variant-ui.test.ts`

- [ ] หน้า Stock In/Out เลือก Product แล้วเลือก Variant ในบรรทัดเดียว
- [ ] แสดง Product stock รวมและแตกตามสี/ไซซ์
- [ ] เพิ่ม Flow ปรับยอดพร้อมเหตุผลและ Movement reference
- [ ] ลดเมนูซ้ำซ้อนและรักษา Permission เดิม
- [ ] แสดงสถานะใกล้หมด/หมด และข้อความ error ภาษาไทย

### Task 7: Verification and handoff

**Files:**
- Modify: `backend/src/migrations/README.md`
- Create: `docs/product-variant-stock.md`

- [ ] รัน migration บนฐาน local และตรวจยอดก่อน/หลัง
- [ ] ทดสอบ Product ทั้ง 4 รูปแบบ
- [ ] ทดสอบ duplicate SKU, duplicate option, Stock In, Stock Out, adjustment, insufficient stock และ concurrent requests
- [ ] รัน backend typecheck/tests และ frontend build/tests
- [ ] สรุปไฟล์ที่แก้ ผลทดสอบ และข้อจำกัดที่เหลือ

