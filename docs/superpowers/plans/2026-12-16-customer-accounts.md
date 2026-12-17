# Customer Accounts and Secure Checkout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** เพิ่มระบบสมาชิก Customer ด้วยเบอร์โทรศัพท์และ PIN 6 หลัก เชื่อมกับ Product/Variant/Stock/Order และบังคับ Login ก่อนสร้าง Order โดยรักษาความปลอดภัยข้อมูลส่วนบุคคล

**Architecture:** แยก Customer ออกจากตาราง `users` ของ Admin โดยใช้ `customers`, `customer_addresses`, `customer_sessions` และ `customer_login_attempts`; Order จะอ้างอิง `customer_id` และเก็บ snapshot ข้อมูลสินค้า/ราคาเดิมไว้ ฝั่ง API จะตรวจ Authentication/Authorization ทุกครั้ง ไม่เชื่อการตรวจสอบจาก Frontend

**Tech Stack:** Vue 3 + TypeScript + Ant Design Vue, Express + Sequelize + MySQL, Argon2id, AES-256-GCM, HMAC-SHA256, HttpOnly cookie session

**Spec:** Customer registration/login/security requirements supplied in the conversation attachment on 2026-12-16

## Global Constraints

- ไม่ใช้ Username, Email หรือ SMS OTP ในการสมัคร
- PIN ต้องเป็นตัวเลข 6 หลัก, ห้ามค่าเดาง่าย เช่น `123456`, `000000`, `111111`
- ห้ามเก็บ PIN แบบ Plain Text, MD5 หรือ SHA-256 เดี่ยว ๆ; ใช้ Argon2id พร้อม salt และ pepper
- เบอร์โทรศัพท์ใช้ AES-256-GCM ก่อนเก็บ และใช้ HMAC-SHA256 blind index สำหรับค้นหา/unique
- Encryption key และ pepper ต้องอยู่นอก Database และ Source Code ผ่าน environment/secret manager
- ห้ามใช้เบอร์โทรศัพท์เพียงอย่างเดียวสำหรับการกู้คืน PIN; ใช้ Admin reset พร้อม Audit Log
- ห้ามเปิดเผย PIN หรือข้อมูลส่วนบุคคลใน log/API response ที่ไม่จำเป็น
- Customer ต้อง Login ก่อนสร้าง Order; ห้าม Guest Checkout
- Order ต้องผูก `customer_id` และตรวจสิทธิ์เจ้าของ Order ทุกครั้ง
- การเปลี่ยนแปลง Stock และการสร้าง Order ต้องอยู่ใน transaction/idempotency flow เดิม

## Review Focus

- เบอร์โทรศัพท์รูปแบบต่างกันแต่เป็นหมายเลขเดียวกันต้อง normalize เป็น blind index เดียวกัน
- PIN ง่าย, PIN ไม่ตรงกัน, login ผิดซ้ำ และ account enumeration ต้องตอบข้อความกลาง
- Session หมดอายุ/ถูก revoke แล้วต้องสร้าง Order หรือดู Order ไม่ได้
- Customer A ห้ามอ่านหรือแก้ไข Order/Address ของ Customer B
- ข้อมูลที่เข้ารหัสต้องถอดได้เฉพาะ service ที่ได้รับ key และต้องไม่หลุดเข้า log

### Task 1: Customer schema and cryptographic primitives

**Files:**
- Create: `backend/src/migrations/20261216000600-customers.ts`
- Create: `backend/src/services/customer-crypto.service.ts`
- Modify: `backend/src/migrations/runner.ts`
- Modify: `backend/src/models/index.ts`
- Modify: `.env.example` or project environment documentation
- Test: `backend/tests/unit/customer-crypto.test.ts`

- [ ] เพิ่ม `customers`, `customer_addresses`, `customer_sessions`, `customer_login_attempts`
- [ ] เพิ่ม `customer_id` ใน `orders` และ index ที่จำเป็น โดยไม่ลบ Order เดิม
- [ ] เพิ่ม AES-256-GCM encrypt/decrypt และ HMAC blind index พร้อม key length validation
- [ ] เพิ่ม normalization เบอร์โทรศัพท์ไทยก่อนสร้าง blind index
- [ ] ทดสอบ round-trip encryption, different ciphertext per encryption, wrong key failure, and normalized phone uniqueness

### Task 2: Customer registration and authentication API

**Files:**
- Create: `backend/src/services/customer-auth.service.ts`
- Create: `backend/src/controllers/customer-auth.controller.ts`
- Create: `backend/src/routes/customer-auth.routes.ts`
- Create: `backend/src/validators/customer-auth.validators.ts`
- Modify: `backend/src/routes/index.ts`
- Modify: `backend/package.json`
- Test: `backend/tests/unit/customer-auth.test.ts`
- Test: `backend/tests/integration/customer-auth-http.test.ts`

- [ ] เพิ่ม Argon2id dependency/configuration และ hash PIN ด้วย pepper
- [ ] `POST /customer/auth/register` รับ phone, pin, confirmPin, privacyConsent
- [ ] `POST /customer/auth/login` รับ phone และ pin พร้อม generic failure response
- [ ] ใช้ HttpOnly/Secure/SameSite cookie session และ rotate/revoke session
- [ ] เพิ่ม rate limit ต่อ IP + phone blind index, failed-attempt lockout และ timing-safe checks
- [ ] ห้าม reset PIN ด้วยเบอร์โทรศัพท์อย่างเดียว; เพิ่ม Admin reset flow ในงาน Admin

### Task 3: Customer frontend authentication

**Files:**
- Create: `frontend/src/views/CustomerRegisterView.vue`
- Create: `frontend/src/views/CustomerLoginView.vue`
- Create: `frontend/src/stores/customerAuth.ts`
- Create: `frontend/src/customer-auth.css`
- Modify: `frontend/src/router/index.ts`
- Modify: `frontend/src/main.ts`
- Test: `frontend/src/tests/customer-auth-ui.test.ts`

- [ ] สร้าง Register/Login แบบ Mobile First ใช้ช่อง PIN ตัวเลข 6 ช่องและปุ่มแสดง/ซ่อน
- [ ] แสดง validation ภาษาไทยโดยไม่เปิดเผยว่าเบอร์มีบัญชีหรือไม่
- [ ] เพิ่ม initialize session และ redirect กลับ Checkout เดิมหลัง Login สำเร็จ
- [ ] แสดง Privacy Policy และบันทึก consent แยกจาก marketing consent

### Task 4: Secure order ownership and checkout gate

**Files:**
- Modify: `backend/src/routes/orders.routes.ts`
- Modify: `backend/src/migrations/20261216000200-orders.ts` or follow-up migration only
- Modify: `frontend/src/views/StoreCheckoutView.vue`
- Modify: `frontend/src/types/api.ts`
- Test: `backend/tests/integration/customer-orders.test.ts`

- [ ] บังคับ customer session ก่อน `POST /orders`
- [ ] ผูก Order กับ `customer_id` และใช้ customer identity จาก session เท่านั้น
- [ ] ตรวจราคา/Variant/Stock จาก Database ฝั่ง server และกัน duplicate/idempotency
- [ ] ถ้ายังไม่ Login ให้เก็บ cart ไว้และพาไป Login จากนั้นกลับ Checkout เดิม
- [ ] แยก payment slip upload ให้ตรวจ ownership ของ Order ก่อนทุกครั้ง

### Task 5: Customer profile, addresses, and order history

**Files:**
- Create: customer profile/address controllers/routes
- Create: `frontend/src/views/CustomerProfileView.vue`
- Create: `frontend/src/views/CustomerOrdersView.vue`
- Modify: `frontend/src/router/index.ts`
- Modify: `frontend/src/types/api.ts`
- Test: `backend/tests/integration/customer-profile-orders.test.ts`

- [ ] ดู/แก้ชื่อ, เพิ่ม/แก้/ลบที่อยู่ และเปลี่ยน PIN โดยต้องยืนยัน PIN เดิม
- [ ] แสดง Order history เฉพาะ Customer เจ้าของ พร้อม SKU, สี, ไซซ์, ราคา snapshot, payment/order status
- [ ] รองรับ logout และ revoke ทุก session
- [ ] Mask phone ในหน้าที่ไม่จำเป็นต้องเห็นเต็ม

### Task 6: Admin customer management and recovery

**Files:**
- Create: customer admin controller/routes/view
- Modify: `frontend/src/layouts/AppLayout.vue`
- Modify: permissions seed/migration
- Test: `backend/tests/integration/customer-admin.test.ts`

- [ ] เพิ่มเมนู Customer Management พร้อม permission แยก
- [ ] แสดง phone แบบ masking เป็นค่าเริ่มต้น และ full value เฉพาะสิทธิ์ที่กำหนดพร้อม Audit Log
- [ ] Admin reset PIN ต้องสร้าง temporary reset flow/force change และห้ามอ่าน PIN เดิม
- [ ] บันทึก audit action โดยไม่ใส่ PIN, key, plaintext phone หรือ address ใน log

### Task 7: PDPA, security hardening, and verification

**Files:**
- Create: `docs/customer-security-and-pdpa.md`
- Modify: `backend/src/middlewares/*`, rate limit configuration, audit handling
- Test: security/integration suites

- [ ] ตรวจ CORS/CSRF/cookie/TLS/security headers และ session fixation
- [ ] เพิ่ม data retention/configuration และแนวทาง access/export/delete request
- [ ] ทดสอบ SQL injection, XSS payload, account enumeration, brute force, session expiry, cross-customer access
- [ ] รัน backend tests/typecheck และ frontend build/tests
- [ ] สรุปข้อจำกัดที่ยังต้องใช้ production secret manager, HTTPS และ operational monitoring

## Execution Order

ทำตามลำดับ Task 1 → 2 → 3 → 4 → 5 → 6 → 7 โดยแต่ละ Task ต้องมี failing test ก่อน production code และต้องรัน migration เฉพาะ Local/isolated database ก่อน ไม่เปลี่ยน Production โดยไม่มีอนุมัติ
