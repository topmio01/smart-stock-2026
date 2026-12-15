# SMART STOCK: Threat Model และแผนทดสอบความปลอดภัย

สถานะ: **แผนตามข้อกำหนด ยังไม่ใช่ผลตรวจ source code**  
เจ้าของ: Shield  
ฐานข้อกำหนด: SMART STOCK project brief และ `TASKS.md` ณ 2026-12-14

## 1. ขอบเขตและสถานะหลักฐาน

เอกสารนี้แปลงข้อกำหนดด้านความปลอดภัยของระบบหลายคลังเป็น threat model และ test plan สำหรับใช้หลังรวมระบบแล้ว ครอบคลุม authentication/refresh token, cookies/CSRF, RBAC และ warehouse scope, API validation/rate limits/CORS, uploads, audit/ledger integrity, secrets/logging, SQL injection/XSS, dependencies/containers และ production boundary

**ไม่ใช่ผลยืนยันช่องโหว่หรือการรับรองความปลอดภัย:** ใน kickoff snapshot ที่อ่านพบเพียง `TASKS.md`; ยังไม่มี application source, security tests, dependency lockfiles หรือ runtime ให้ตรวจและทดสอบ จึงยังระบุไม่ได้ว่าข้อกำหนดใดทำงานจริง ไม่มีการรัน tests, เรียก API, สร้างข้อมูลธุรกรรม หรือเปลี่ยนแปลง environment ในงานนี้

## 2. เป้าหมายการป้องกันและขอบเขตความเชื่อถือ

### ข้อมูลและการทำงานสำคัญ

- บัญชีผู้ใช้, password hash, access/refresh tokens, role/permission และการผูกผู้ใช้กับคลัง
- ข้อมูลสินค้า, supplier, ราคาทุน/ราคาขาย, เอกสารรับ-จ่าย-โอน-ตรวจนับ, lot/serial และไฟล์แนบ
- Inventory balance และ stock movement ledger ซึ่งใช้ยืนยันยอดและมูลค่าสินค้า
- Audit logs, login history, exports, reports, notifications และ system settings
- ความพร้อมใช้งานและความถูกต้องของ MySQL, Redis, API และไฟล์เอกสาร

### ผู้โจมตีและความผิดพลาดที่ต้องพิจารณา

- ผู้ไม่ผ่านการยืนยันตัวตนที่ยิง API โดยตรงหรือผ่าน browser
- ผู้ใช้ที่ล็อกอินแล้วพยายามข้าม role หรือเปิดดู/แก้ข้อมูลต่างคลัง
- บัญชีสิทธิ์ต่ำที่ถูกยึด, ผู้ใช้ภายในที่ใช้สิทธิ์เกินหน้าที่ หรือ token ที่ถูกขโมย/replay
- ข้อมูล/API/file ที่ผิดรูปแบบ, script หรือไฟล์อันตรายจากผู้ใช้
- ความผิดพลาดจากคำขอพร้อมกัน, retry, double-submit หรือข้อมูลที่เปลี่ยนระหว่างตรวจนับกับอนุมัติ
- dependency, container image, environment หรือ log ที่รั่วข้อมูล/เปิดบริการเกินจำเป็น

### Trust boundaries ที่ต้องยืนยันใน implementation

```text
Browser / scanner / imported file
             │ untrusted input
             ▼
       Nginx / HTTPS
             │ allowlisted routes and origins
             ▼
 Express API ───── Redis (rate limit/cache)
      │
      ├────────── MySQL (RBAC, transactions, ledger)
      └────────── private file storage / export / notification
```

Frontend เป็นเพียงส่วนช่วยประสบการณ์ผู้ใช้; API ต้องตรวจ identity, permission และ warehouse scope เองทุกครั้ง ส่วน Redis, MySQL และพื้นที่เก็บไฟล์ต้องไม่เปิด public โดยตรง

## 3. หลักการจัดลำดับผลทดสอบ

| ระดับ | ตัวอย่างผลกระทบ | เกณฑ์จัดการ |
|---|---|---|
| Critical | ข้าม auth/RBAC แล้วแก้ยอดหรือ ledger ได้วงกว้าง, token/secret production รั่ว, SQLi ทำลายหรืออ่านฐานข้อมูลได้ | หยุด release จนแก้และทดสอบซ้ำผ่าน |
| High | อ่าน/แก้ข้อมูลต่างคลัง, refresh token ใช้ซ้ำแล้วยังใช้ได้, อนุมัติธุรกรรมซ้ำ/ทำ stock ติดลบ, upload นำไปสู่ code execution | ห้ามเปิด production จนแก้หรือมีข้อยกเว้นที่เจ้าของระบบอนุมัติพร้อมควบคุมความเสี่ยง |
| Medium | rate limit/CORS/audit/validation ผิดบางกรณี, query หรือ export กินทรัพยากรสูง, log เก็บข้อมูลส่วนบุคคลเกินจำเป็น | แก้ก่อนเปิดใช้งานกลุ่มผู้ใช้จริงหรือกำหนดแผนพร้อมเจ้าของและวันปิดงาน |
| Low | hardening หรือข้อความ error ที่ไม่ทำให้ข้ามขอบเขตข้อมูลได้ | บันทึกและจัดลำดับตามความเสี่ยงรวม |

ระดับเริ่มต้นใน test cases เป็นระดับความเสี่ยงที่คาดจาก requirement; ให้ปรับจากผลกระทบจริง, exposure, privilege ที่ต้องมี และมาตรการชดเชยที่ตรวจยืนยันแล้ว

## 4. แผนทดสอบตามข้อกำหนด

การทดสอบ API ให้ทำใน development/test environment ที่แยกจากระบบอื่น ใช้บัญชีและข้อมูล fixture สังเคราะห์เท่านั้น ทุก negative test ต้องยืนยันทั้ง HTTP response และผลข้างเคียงในฐานข้อมูล/ไฟล์/ledger ว่าไม่เกิดการเปลี่ยนแปลง

| ID / Priority | พื้นที่และภัยคุกคาม | วิธีทดสอบหลังมี implementation | ผลที่ต้องได้ |
|---|---|---|---|
| AUTH-01 / P0 | Login brute force, enumeration, password ที่จัดเก็บย้อนกลับได้ | ทดสอบบัญชีถูก/ผิด, user ที่ไม่มีอยู่, password ผิดซ้ำ, account disabled; ตรวจ storage และ response โดยไม่อ่าน/พิมพ์ password จริง | ใช้ bcrypt ตาม brief; ไม่เปิดเผยว่าบัญชีใดมีอยู่; throttling/lockout แบบไม่เปิดช่อง DoS ต่อบัญชี; ปฏิเสธบัญชีที่ปิด |
| AUTH-02 / P0 | JWT อายุยาว, algorithm/config สับสน, token ไม่มี/ผิดลายเซ็น | ลอง token หมดอายุ, signature/claims ผิด, issuer/audience ผิด และ algorithm ที่ไม่อนุญาต | API ปฏิเสธ token; access token อายุสั้น; ไม่มีข้อมูลลับใน claims; ไม่ยอมรับ token ที่ไม่มีการตรวจลายเซ็น/claims |
| AUTH-03 / P0 | Refresh-token theft/replay และ rotation race | ใช้ refresh แล้ว replay token เก่า; ส่ง refresh พร้อมกันสองคำขอ; logout แล้วลอง token เดิมและ token ใน family เดียวกัน | token ใช้ได้ครั้งเดียว; rotation เป็น atomic; replay ถูกปฏิเสธและ revoke session/family ตามนโยบาย; logout ทำให้ refresh ใช้ไม่ได้ |
| AUTH-04 / P0 | Cookie theft, CSRF หรือ session fixation | ตรวจ `HttpOnly`, `Secure` เมื่อ HTTPS, `SameSite` ที่เหมาะกับ flow, `Path`/`Domain`; ส่ง mutation โดยไม่มี CSRF token หรือ Origin ที่เชื่อถือไม่ได้; ลอง token/session ก่อนและหลัง login | refresh token อยู่ใน HttpOnly cookie เท่านั้น; state-changing request ป้องกัน CSRF ตามรูปแบบ cookie; session/token ใหม่หลัง login; ไม่ส่ง refresh token ใน JSON หรือ URL |
| AUTHZ-01 / P0 | Role escalation และการพึ่ง frontend ซ่อนปุ่ม | เรียก API โดยตรงในฐานะ Viewer, Auditor, Stock Staff, Warehouse Manager, Admin และ Super Admin; ลอง route/verb/field ที่ role ไม่มีสิทธิ์ | Backend deny-by-default; Viewer อ่านตามขอบเขต; Auditor อ่านแต่เขียนไม่ได้; เฉพาะ role ที่ได้รับสิทธิ์ทำ action; UI ไม่ถูกใช้เป็น access control |
| AUTHZ-02 / P0 | IDOR/cross-warehouse access (ใช้ ID ของเอกสาร/สินค้า/ไฟล์จากคลังอื่น) | ใช้ผู้ใช้ที่ผูก WH-A ขอ GET/update/approve/export/download ID ของ WH-B; เปลี่ยน `warehouseId`, nested item ID, query filter และ bulk IDs ใน request | ปฏิเสธหรือไม่เปิดเผย resource ต่างคลัง; การกรอง scope ใช้ identity/สิทธิ์จาก server; ทุก object, report และไฟล์ตรวจ scope ซ้ำที่ backend |
| AUTHZ-03 / P0 | Manager อนุมัติคลังผิดหรืออนุมัติเอกสารตนเองโดยมิชอบ | ทดลองอนุมัติ/ปฏิเสธ/ยกเลิกข้ามคลังและสลับ owner/approver ตาม policy ที่ตกลง | ตรวจสิทธิ์ตามคลังและ workflow; บันทึก actor; ถ้ามี separation-of-duties rule ต้องปฏิเสธ self-approval |
| API-01 / P0 | Malformed input, mass assignment, type confusion และ overflow | ส่ง field ขาด/เกิน, object แทน string, array แทน id, enum ผิด, whitespace, Unicode, null, ค่าติดลบ/ศูนย์/เกิน precision, จำนวนเงินหรือปริมาณเกินขอบเขต | Zod schema แบบ strict/allowlist; ปฏิเสธก่อนเรียก service/DB; คำนวณเงิน/จำนวนด้วย Decimal ไม่ใช้ float; ไม่มีการตั้ง role/status/owner/warehouse จาก field ที่ไม่ได้อนุญาต |
| API-02 / P1 | Resource exhaustion จาก body/query/ค้นหา/report/export | ส่ง body เกินเพดาน, query ยาว, page size สูง, sort/filter ชื่อคอลัมน์ไม่รู้จัก, report ช่วงวันกว้าง | มีขนาด/ช่วงเวลา/page size สูงสุด; sorting/filter ใช้ allowlist; ตอบ 400/413/422/429 ที่เหมาะสม; งานหนักถูกจำกัดเวลา/ขนาดและไม่อ่านตารางทั้งหมดโดยไม่จำเป็น |
| API-03 / P1 | Brute force, scraping และ mutation flood | ส่งคำขอซ้ำต่อ IP และบัญชีใน auth, API, barcode lookup, upload และ export; ทดสอบเมื่อ Redis ช้าหรือหยุดใน test environment | rate limit มี quota แยกตามความเสี่ยงและ key ที่เชื่อถือได้; ตอบ 429 พร้อม retry policy; นโยบาย Redis ล้มเหลวระบุชัดและไม่เปิดบริการโดยไร้ขีดจำกัด; ห้ามเชื่อ `X-Forwarded-For` จาก client ที่ไม่ใช่ trusted proxy |
| API-04 / P1 | CORS misconfiguration และ cross-origin data access | ทดสอบ origin ที่อนุญาต/ไม่อนุญาต, `null`, wildcard, credentials, methods/headers และ preflight | allowlist เป็น origin เต็มที่ชัดเจน; ไม่สะท้อน Origin ใดก็ได้; ไม่ใช้ wildcard ร่วม credentials; origin ที่ไม่อนุญาตอ่านข้อมูล/ส่ง mutation ที่ browser ยอมรับไม่ได้; CORS ไม่แทน auth/CSRF |
| UPLOAD-01 / P0 | Web shell, polyglot, path traversal และไฟล์แฝงใน product image/attachment | ส่งไฟล์นามสกุลปลอม, MIME ปลอม, signature ไม่ตรง, SVG/HTML, double extension, ชื่อ `../`, ชื่อ Unicode/ยาว, empty file และไฟล์เกินจำนวน/ขนาด | allowlist ชนิดที่ธุรกิจต้องรองรับ; ตรวจ signature/decode ไม่เชื่อ MIME จาก client; สร้างชื่อสุ่ม; เก็บนอก webroot/private storage; ไม่มี path traversal หรือ execute ได้ |
| UPLOAD-02 / P1 | Malware, decompression bomb, metadata/ข้อมูลต่างคลังรั่ว | ใช้ fixture ปลอดภัยสำหรับไฟล์เสีย/ภาพใหญ่มาก/metadata; ตรวจ upload, preview, download, delete และ URL ที่หมดอายุ | จำกัด bytes, dimensions, จำนวน/เวลา; ถ้ารองรับ archive ให้จำกัด expanded size; scan/re-encode ตามนโยบาย; download ต้อง auth+warehouse scope; URL ไม่เป็น public ถาวร; ไม่เปิด metadata ที่ไม่จำเป็น |
| INV-01 / P0 | Negative stock, lost update, race condition และ double approval | ใช้ concurrent requests เบิกยอดเดียวกัน, approve เอกสารซ้ำ, retry หลัง timeout และ approve เอกสารที่ถูก cancel | stock เปลี่ยนผ่าน Inventory Service ใน DB transaction; lock/ตรวจยอดล่าสุดก่อน commit; ไม่มี stock ติดลบ; คำขอซ้ำ idempotent หรือปฏิเสธ; rollback ทุกตารางเมื่อขั้นตอนใดล้มเหลว |
| INV-02 / P0 | ปลอม/แก้/ลบ ledger หรือ balance โดยตรง | ลอง endpoint/model operation แก้หรือลบ movement, ปรับ balance ผ่าน product API, DB application user และ workflow ยกเลิก | ledger append-only สำหรับ app path; stock correction เป็น reversal ใหม่พร้อมเหตุผลและผู้ทำ; balance กับ movement อยู่ transaction เดียว; DB permissions จำกัด; reconciliation ตรวจพบยอดไม่ตรง |
| INV-03 / P0 | Ledger spoofing, audit omission หรือ log injection | ทำ receive/issue/transfer/count/reversal ที่สำเร็จและล้มเหลว; ใช้ remark มี newline/ควบคุม; ตรวจ actor, before/after, document, warehouse และ correlation | ทุก mutation ที่ commit มี movement/audit ครบใน transaction; rollback ไม่ทิ้ง movement ปลอม; audit ระบุ actor/action/time/target/warehouse; ป้องกันการแก้ไข/ลบโดย role ปกติ; ข้อความผู้ใช้ถูก encode ใน log |
| INV-04 / P1 | Duplicate transfer, same-warehouse transfer, stale count, FIFO/FEFO/serial collision | dispatch/receive ซ้ำ, source=destination, ทำ movement หลัง snapshot count, expiry หลาย lot, serial ซ้ำ/ย้ายคลัง | workflow transition ถูกจำกัด; transfer in-transit ไม่ถูกนับเป็นปลายทางก่อนรับ; receive/dispatch ครั้งเดียว; count stale ต้องคำนวณใหม่/ปฏิเสธ; FIFO/FEFO ใช้ lot ที่ถูกต้อง; serial unique ตาม scope และมีสถานะ/คลังปัจจุบันเดียว |
| DATA-01 / P0 | SQL injection ผ่าน search, filters, IDs, imports และ report sort | ใส่ quote/comment/boolean payload ในทุก field/query; ทดสอบ sort/column, bulk update และ Sequelize operators | parameterized query/ORM bind ทุกค่า; identifiers มาจาก allowlist ไม่ต่อ input ตรง; payload ถูกเก็บ/ค้นเป็นข้อมูลธรรมดา; ไม่มีข้อมูลอื่นหรือการเปลี่ยน schema จาก request |
| DATA-02 / P1 | XSS stored/reflected/DOM ผ่านสินค้า, supplier, remark, filename, notification และ error | ใส่ HTML/script/event-handler payload ในทุกข้อความและดู list/detail/toast/report/print/export; ตรวจ template bindings และ DOM sinks | browser แสดงเป็นข้อความหรือ sanitize ด้วย policy; ห้ามใช้ `v-html` กับข้อมูลที่ผู้ใช้ควบคุมโดยไม่มี sanitizer; ไม่ต่อ HTML ลง DOM; URL/attribute ผ่าน allowlist; CSP ช่วยลดผลกระทบแต่ไม่แทน escaping |
| DATA-03 / P1 | Spreadsheet formula injection ใน CSV/Excel | ส่งค่าเริ่มด้วย `=`, `+`, `-`, `@`, tab/CR/LF ในชื่อ/remark แล้วเปิดผล export ด้วย spreadsheet test fixture | export encode/escape formula cells ตาม format; ไม่มีสูตรที่ผู้ใช้แทรกให้คำนวณหรือดึงข้อมูล; ตัวเลขเงินจริงยังคงค่าและ precision ถูกต้อง |
| SECRET-01 / P0 | Default credentials, secret ใน source/image/env file หรือ production runtime | ตรวจ source, Git history ตามสิทธิ์, `.env.example`, image layers, Compose config และ startup เมื่อ secret ขาด; ใช้ค่าทดสอบเท่านั้นและไม่พิมพ์ค่าจริง | ไม่มี shared/default production password; production fail closed เมื่อ secret หาย; `.env.example` มี placeholder เท่านั้น; secret ส่งผ่าน secret store/runtime ที่ควบคุม; credentials DB แยกสิทธิ์จาก root และ rotate ได้ |
| SECRET-02 / P1 | Password/token/PII รั่วใน log, error, tracing หรือ analytics | สร้าง auth failure, DB error, upload failure และ validation error ด้วย secret canary ปลอม; ตรวจ log sink/response | ไม่บันทึก password, access/refresh token, API key, cookie, full auth header หรือไฟล์แนบ; response client เป็น generic พร้อม correlation ID; log จำกัด PII, sanitize control chars และกำหนด retention/access |
| DEP-01 / P1 | Known vulnerable dependency หรือ supply-chain drift | รัน package audit/SCA กับ lockfiles ทุก workspace (production และ dev), ตรวจ transitive deps, license/policy และสร้าง SBOM ใน CI | lockfile ใช้ install แบบ deterministic; ไม่มี Critical/High ที่ยังไม่จัดการ; มีนโยบาย patch/SCA และหลักฐานเวอร์ชันที่สแกน; ผล audit ระบุเวลาและแหล่งข้อมูล |
| DEP-02 / P1 | Container/Compose เปิดบริการ, root process, secrets ใน layer, dev tooling ใน prod | ตรวจ Dockerfile/image/Compose effective config; สแกน image; ตรวจ UID, capabilities, mounts, exposed ports, health endpoints และ production command | production ใช้ runtime/minimal image และ non-root; ไม่ mount source/dev node_modules; ไม่รัน Vite/tsx watch; MySQL/Redis อยู่ private network ไม่มี public host binding; มีเฉพาะ ingress ที่จำเป็น; ไม่มี secret ใน image/layer; pin/tag/digest และอัปเดต base image |
| PROD-01 / P0 | Local-development defaults ถูกนำขึ้น shared/production โดยไม่ตั้งใจ | ตรวจ release Compose/profile/env/CI config; ลอง startup production profile โดยไม่มี required secure config; ตรวจ binding และ TLS termination | dev/prod แยกชัด; production ปฏิเสธ default credential, wildcard CORS, HTTP ภายนอก และ dev server; ingress ใช้ HTTPS; DB/Redis ไม่ public; Swagger/debug/health ไม่เผย secret/config; ไม่มีการ deploy จริงในแผนนี้ |

## 5. Data fixtures และเงื่อนไขทดสอบ

สร้าง fixture สังเคราะห์ในฐานข้อมูลเฉพาะของโปรเจกต์:

- ผู้ใช้หนึ่งบัญชีต่อ role และผู้ใช้ที่ไม่ผูกคลัง
- คลัง WH-A และ WH-B; กำหนดผู้ใช้ที่มีสิทธิ์เฉพาะแต่ละคลังและผู้ใช้หลายคลัง
- สินค้า NORMAL, LOT และ SERIAL; ยอดคงเหลือที่มีพอ, เท่ากับ, และน้อยกว่าปริมาณเบิก
- เอกสารทุกสถานะสำคัญ รวม pending, approved, rejected, cancelled และ transfer in-transit
- ข้อมูลทดสอบมี PII ปลอมเท่านั้น; canary สำหรับ secret/log เป็นค่าเฉพาะทดสอบ ไม่ใช่ secret จริง

ก่อนรัน integration/concurrency/upload tests ให้ยืนยันชื่อ database, Compose project, volumes และ host ports ว่าเป็นของ SMART STOCK โดยเฉพาะ ห้ามใช้/หยุด/ลบ/รีเซ็ต container หรือ volume ของโปรเจกต์อื่น ห้ามยิงทดสอบกับ production; destructive fixture cleanup ทำได้เฉพาะ DB ที่สร้างขึ้นเพื่อ test และต้องยืนยันเป้าหมายก่อน

## 6. เกณฑ์ปล่อยผ่านและหลักฐาน

1. Test case P0 ทุกข้อมีผลจริงจาก unit/integration/E2E ตามความเหมาะสม โดยเก็บเฉพาะคำสั่ง, ผลผ่าน/ไม่ผ่าน, test ID และหลักฐานที่ไม่มี secret/PII จริง
2. Unauthorized, wrong-role และ wrong-warehouse requests ถูกปฏิเสธที่ API; frontend visibility ไม่ถือเป็นหลักฐาน authorization
3. Concurrency, duplicate approval, rollback, reversal และ reconciliation assertions ยืนยันทั้ง response และ DB state
4. CORS, cookie flags, CSRF และ rate-limit ทดสอบผ่าน configuration ของ production-like local environment ไม่อนุมานจาก source อย่างเดียว
5. Dependency audit/SBOM และ container scan ระบุวันที่, lockfile/image ที่ตรวจ และ unresolved advisories; ไม่กล่าวว่า scan ผ่านหากไม่ได้รัน
6. Critical/High ต้องแก้และ retest หรือมีข้อยกเว้นความเสี่ยงที่เจ้าของระบบอนุมัติ; ห้ามรายงานว่า “ปลอดภัย” จากการมี test plan เพียงอย่างเดียว

## 7. รายงานผลเมื่อได้รับมอบหมาย source review หลัง integration

แยกแต่ละรายการเป็น:

- **Verified finding:** ทำซ้ำได้ มีไฟล์/บรรทัดหรือ endpoint, เงื่อนไข, ผลกระทบ และหลักฐานจาก test/command ที่รันจริง
- **Requirement gap:** ข้อกำหนดที่ยังไม่มี implementation หรือหลักฐาน; ระบุว่ายังไม่ยืนยัน exploitability
- **Not tested / blocked:** สิ่งที่ไม่ได้ทดสอบและเหตุผล เช่น ไม่มี test environment หรือ fixture ที่ปลอดภัย
- **No issue observed in reviewed scope:** ระบุ scope และวิธีตรวจ หลีกเลี่ยงการเหมารวมทั้งระบบ

เมื่อจัดทำตอน kickoff แผนฉบับนี้มีเฉพาะ requirement-based threats และ test cases; section 8 ด้านล่างเพิ่มผลอ่าน source ภายหลังตามการมอบหมายใหม่

## 8. Phase 1 source review snapshot — 2026-12-14 (rechecked after auth updates)

ขอบเขตที่ตรวจ: backend auth/API/config/seeder/tests, frontend auth client/store, Compose/env, dependency lock/audit และ route registration ที่มีใน working tree ขณะตรวจ การตรวจนี้เป็น static review พร้อม npm audit; **ไม่ได้เริ่ม containers, ไม่เรียก API, ไม่รัน build หรือ test suite และไม่แก้ implementation**

### Verified findings และ requirement gaps

| ระดับ / ประเภท | หลักฐานและผลกระทบ | แนวแก้ / สถานะ |
|---|---|---|
| **Medium — Conditional browser integration risk; prior root-path defect corrected in source** | Frontend แนบ X-CSRF-Token ผ่าน csrfHeaders() แล้ว (frontend/src/services/api.ts:3,17; frontend/src/services/auth.ts:3,11,15), และ backend แยก cookie path: refresh token ยังคง /api/v1/auth แต่ CSRF cookie ใช้ `/` ทั้งตอน set และ clear (backend/src/controllers/auth.controller.ts:6-7,32-45). Targeted HTTP test ยืนยัน Path=/ สำหรับ CSRF cookie, path เดิมสำหรับ refresh cookie, HttpOnly flags, refresh/logout HTTP flow และ clear-cookie path. Same-origin SPA ที่ root จึงไม่พบ path blocker เดิม. อย่างไรก็ดี csrfHeaders() อ่าน document.cookie (frontend/src/services/session.ts:8-19); ถ้า browser frontend ใช้คนละ host กับ API จะอ่าน cookie ของ API host ไม่ได้ แม้ CORS/credentials อนุญาต. Test ปัจจุบันใส่ Cookie และ header ด้วย helper เอง จึงยังไม่ยืนยัน cookie jar/browser origin จริง. Logout เรียก revokeFamily(sessionId, undefined, userId) และ repository update ตั้ง revokedAt ให้ token active ใน family/user เดียวกัน (backend/src/services/auth.service.ts:240-241; backend/src/repositories/auth.repository.ts:39-44), แต่ยังไม่มี SQL-backed proof | ยืนยัน deployment ใช้ same-origin host/path หรือเปลี่ยน CSRF flow ให้รองรับ cross-host deployment; เพิ่ม browser-level test จาก cookie jar จริง และ SQL-backed test ที่ยืนยัน revokedAt/family. **ไม่พบ root-path defect เดิมใน source ปัจจุบัน; ยังไม่ยืนยัน browser/deployment behavior หรือการ revoke ใน DB** |
| **P0 — Requirement gap / release gate** | Route registry มีเพียง health และ /auth (backend/src/routes/index.ts:8-12); ยังไม่มี business API routes สำหรับสินค้า, stock documents, transfer, count, reports หรือ warehouse data. Middleware RBAC/scope มีอยู่ (backend/src/middlewares/authorize.ts:4-30) แต่ยังไม่มี route/query จริงให้ยืนยันการบังคับใช้ | ห้ามถือว่า authorization หรือ warehouse isolation ผ่าน; หลัง routes เข้ามา ให้ตรวจทุก GET/write/export/download และบังคับ scope ใน data query/service ไม่พึ่ง middleware/UI อย่างเดียว |
| **Medium — SQL-backed test-coverage gap** | backend/tests/integration/auth-http.test.ts ใช้ fakeAuthService และ pass-through rate limiters (lines 48-62,95-103); helper สร้าง Cookie และ X-CSRF-Token ด้วยมือ (lines 86-93). Logout test ยืนยันเพียง fake service call arguments (lines 163-178), ไม่ยืนยัน repository update/DB rows. Source แสดง token hash, transaction, row lock และ family revoke (backend/src/services/auth.service.ts:66-68,175-241; backend/src/repositories/auth.repository.ts:24-44) แต่ rotation/reuse race, family revoke และ logout persistence ยังไม่มี SQL-backed integration evidence. Targeted HTTP suite รันแล้วผ่าน 10/10; เป็นหลักฐาน middleware/HTTP boundary กับ service stub เท่านั้น. `npm run test --workspace=@smart-stock/backend` ล้มเหลว 3 รายการเพราะ contract tests ของ Phase 2-4 คาดหวัง business routes ที่ยังไม่ลงทะเบียน | เพิ่ม test ด้วย DB/Redis test project แยก: refresh token reuse/concurrent race, replay revoke ทั้ง family, logout ทำให้ refresh ใช้ไม่ได้และยืนยัน revokedAt, disabled user, Redis rate limit; เพิ่ม browser test ให้ CSRF header มาจาก client จริง ไม่ป้อน helper เอง. ไม่ถือ HTTP suite pass เป็นหลักฐาน SQL/release gate |
| **Medium — Dependency advisory / verified by audit** | npm audit --workspace=@smart-stock/backend --omit=dev --json พบ uuid@8.3.2 ผ่าน sequelize@6.37.8, advisory GHSA-w5hq-g745-h8pq ระดับ Moderate. Advisory กระทบ v3/v5/v6 เมื่อส่ง output buffer ที่ขนาด/offset ไม่ถูกต้อง; Sequelize ใน lockfile ใช้ CommonJS uuid.v1/uuid.v4 เท่านั้น และ source ที่ติดตั้งเรียกสอง API นี้ จึงยังไม่พบ path จาก application ที่เรียก API ที่มีปัญหา. อย่างไรก็ดี lockfile ยังถูกรายงานและควรปิดรายการ. npm audit แนะนำ Sequelize 3.30.0 ซึ่งเป็น downgrade หลักที่ไม่ควรรับอัตโนมัติ | แนวทางที่มีโอกาสเข้ากันได้โดยคง Sequelize 6: root package.json ใช้ scoped npm override {"overrides":{"sequelize":{"uuid":"11.1.1"}}}. uuid 11.1.1 มี CommonJS require export และ release ระบุ backport fix; ให้ถือเป็น **candidate ยังไม่ผ่าน runtime validation**. หลังผู้ดูแลอนุมัติ dependency change ให้สร้าง lockfile ใหม่ แล้วรัน npm ls/explain uuid, Sequelize startup/model UUID smoke tests, backend build/tests และ npm audit; ห้ามใช้ npm audit fix --force หรือ override แบบกว้างโดยไม่ทดสอบ |
| **Medium — Conditional demo-account risk** | Seeder มี guard NODE_ENV=development และต้อง opt-in ด้วย SMART_STOCK_SEED_DEMO=true (backend/src/seeders/20261214000100-development-demo.ts:26-29; runner:14-16,43-47). แต่เมื่อกำหนด SMART_STOCK_DEMO_PASSWORD บัญชี demo ของทุก role รวม Super Admin จะถูกตั้ง ACTIVE โดยใช้ password เดียวกัน (:31-34,96-107) | ใช้ได้เฉพาะ development ส่วนตัวที่แยกจากผู้ใช้จริง; ห้ามเปิดใน shared staging/production. ทางเลือกปลอดภัยกว่าคือ seed บัญชี inactive หรือสร้าง credential เฉพาะบัญชีแบบชั่วคราวพร้อมบังคับเปลี่ยนก่อนใช้ |
| **Low / hardening — JWT audience** | Access token กำหนดและตรวจ HS256, issuer, expiry, sub, jti, tokenUse (backend/src/services/auth.service.ts:126-135; backend/src/middlewares/authenticate.ts:32-40) แต่ไม่กำหนด/ตรวจ aud | ยังไม่พบ exploit ใน service เดียวนี้; กำหนด audience เฉพาะ API และตรวจให้ตรง หากมีหรือวางแผนมีหลาย consumer ที่อาจใช้ signing key/issuer ร่วมกัน |

### การควบคุมที่เห็นใน source และขอบเขตที่ยังไม่ยืนยัน

- **Refresh rotation:** token สุ่มด้วย CSPRNG, เก็บ SHA-256 hash, ตรวจ expiry/status และอ่านแถว token ด้วย row lock ภายใน transaction; token เก่าที่ถูกใช้ซ้ำทำให้ revoke family (backend/src/services/auth.service.ts:66-68,175-237; backend/src/repositories/auth.repository.ts:24-30,39-44). เป็นหลักฐาน implementation ไม่ใช่ผลทดสอบ concurrency จริง
- **Cookies/CSRF/CORS:** refresh cookie HttpOnly, SameSite Strict, Secure when production or COOKIE_SECURE; CSRF cookie is non-HttpOnly at Path=/ (backend/src/controllers/auth.controller.ts:9-15,31-45). Middleware uses timing-safe token comparison and checks Origin; CORS uses configured origin allowlist and credentials (backend/src/middlewares/require-cookie-csrf.ts:19-35; backend/src/app.ts:30-36; backend/src/services/origins.service.ts:1-6). Frontend sends csrfHeaders() on refresh/logout; same-origin root path is supported in source and targeted HTTP tests. Browser jar/client and cross-host setup remain unverified.
- **Password/secrets:** login ใช้ bcrypt cost 12 และ dummy hash สำหรับ email ที่ไม่พบ (backend/src/services/auth.service.ts:12,147-154). .env.example เว้น secret ว่าง, .env ถูก ignore และไม่มี .env file ใน snapshot ที่เห็น (.env.example:1-21; .gitignore:1-4). ไม่ได้อ่านหรือเปิดเผย secret value
- **Compose/prod boundary:** host ports ของ frontend/backend/MySQL/Redis/Nginx bind 127.0.0.1; Compose ตั้ง NODE_ENV=development, ใช้ dev image targets และ Nginx ฟัง HTTP (docker-compose.yml:4-14,32-54,74-82,92-112; nginx/default.conf:1-4). เหมาะกับ local development ตามขอบเขต แต่ยังไม่ใช่ production deployment configuration; ต้องมี runtime image, TLS ingress และ secret/identity policy ก่อน go-live
- **Logging:** error handler และ readiness handler log object เต็ม (backend/src/middlewares/error-handler.ts:23-29; backend/src/app.ts:43-50). ไม่พบหลักฐานว่า password/token ถูกเขียนลง log โดยตรง; จำกัด log เป็น error code/request ID และ redacted diagnostics ก่อนส่งเข้า shared log store เพื่อลดโอกาสเก็บ SQL/connection details เกินจำเป็น

### Gate และสถานะรายงาน

TASKS.md ยังระบุ Phase 1 gate ว่าเปิดอยู่ (lines 27,126,131). Recheck รอบนี้พบ source แก้ CSRF cookie ให้ Path=/ แล้ว และ targeted auth HTTP suite ผ่าน 10/10 ด้วย `node --import tsx --test tests/integration/auth-http.test.ts`, รวม assertions สำหรับ path/flags/clear-cookie และ HTTP refresh/logout แต่ใช้ service stub และ helper ใส่ CSRF header เอง. Backend full suite ก่อนหน้านี้ผ่าน 28/31 และมี 3 contract checks ล้มเหลวสำหรับ routes Phase 2-4 ที่ยังไม่ลงทะเบียน; ไม่ได้รันซ้ำในรอบนี้. ยังไม่มี browser-cookie test, SQL-backed revoke/rotation tests หรือ frontend build/lint/typecheck. **รายงานนี้ไม่ใช่ clean report:** cookie path issue เดิมแก้แล้วใน source, แต่การทำงานจริงใน browser/deployment และ DB revocation ยังไม่ยืนยัน; release gates ยังเปิด.

แหล่งอ้างอิง advisory: [GitHub Advisory GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq), [uuid v11.1.1 release](https://github.com/uuidjs/uuid/releases/tag/v11.1.1), [uuid CommonJS guidance](https://github.com/uuidjs/uuid).

## Addendum: implementation review update (2026-12-14)

This addendum records a later Shield review; it supersedes the kickoff-only source status above for the image-upload findings, but it is not a full security sign-off.

- **Closed finding:** signature-only image validation is replaced by Sharp decode, MIME/format agreement, dimension/pixel-count limits, single-frame validation, auto-orientation and re-encoding. Shield reports the image unit cases and backend lint/typecheck/build pass.
- **Medium residual:** no upload-specific rate limit or total disk quota was identified. Add per-user/IP upload throttling and a storage quota/cleanup policy before broader use.
- **Image-delete status update:** current source unlinks the file before deleting database metadata. Non-`ENOENT` unlink failures preserve metadata so deletion can be retried; unit tests cover unlink failure and already-missing files. Live failure-path behavior is not independently verified.
- **Acceptance limit:** live upload/download/delete API cases remain unverified because the seeded login was rate-limited (429); no image fixture was uploaded in that run. A separate Phase 2 live product rerun also exposed `images.createdAt` versus physical `created_at` and is awaiting a source fix and acceptance rerun.
- **Reported quality gates:** Shield reports root lint, typecheck, build and `git diff --check` pass. The full backend contract suite remains 35 passed / 1 failed, with 14 Phase 4 routes missing. These are teammate-reported results, not independently rerun in this addendum.

## Addendum: latest backend dependency audit (2026-12-14)

Milin reports `npm audit --workspace=@smart-stock/backend --omit=dev --json` exited 1 with **2 moderate findings and no high/critical findings**. The identified advisory is GHSA-w5hq-g745-h8pq on the production dependency path `sequelize@6.37.8 -> uuid@8.3.2`. The GitHub advisory says the defect is missing buffer-bound checks in uuid v3/v5/v6 when callers supply an output buffer and offset; v1/v4/v7 perform bounds checks. ([GitHub Advisory Database](https://github.com/github/advisory-database/blob/main/advisories/github-reviewed/2026/04/GHSA-w5hq-g745-h8pq/GHSA-w5hq-g745-h8pq.json))

Atlas's source inspection found no direct uuid import under `backend/src`; installed Sequelize code imports uuid v1/v4 for its UUID helpers and uses v4 for query/transaction identifiers. No application path to v3/v5/v6 with caller-controlled buffer/offset was identified in the inspected source, so this advisory currently appears to have **limited direct reachability in this application**. This is a scoped code-path assessment, not proof that the vulnerable transitive package is harmless. The dependency remains vulnerable and the audit remains failing. Keep the item open; do not mark fixed. A compatible uuid override/update is only a candidate until compatibility, startup/model UUID behavior, tests and audit are verified. Do not accept an automatic Sequelize downgrade.

### Later image acceptance update (2026-12-14)

Sentinel subsequently reports the live Phase 2 product/image suite passed 7/7 after the timestamp mapping fix; the suite decoded/re-encoded a valid Sharp PNG, checked normalized bytes on download, and confirmed cleanup left zero active QA products/images. This supersedes the earlier 429-blocked image acceptance statement above. It does not close the Medium upload-rate-limit/disk-quota or Low orphan-file residuals.

### Latest read-only review findings (2026-12-14)

- **Validation review correction:** Raven's finding is stale against current source. `master-data.routes.ts` validates create/update payloads with resource-specific Zod schemas before controllers; `master-data.validators.test.ts` covers missing required fields, invalid values, unknown fields, and empty updates. Live malformed-request behavior remains part of pending master-data API acceptance.
- **Image cleanup review correction:** Raven's orphan-file finding is stale against current source. The delete helper unlinks before destroying metadata and preserves the row on unlink errors other than `ENOENT`; unit tests cover retryable failure and `ENOENT`. Live failure-path behavior remains unverified.
- **Image acceptance evidence:** Sentinel reports the post-fix live product/image API suite passed 7/7 and exact cleanup left zero active QA products/images. Milin separately reports no-DB Phase 2 unit/contract tests 7/7. These are distinct suites. Other master-data CRUD and browser E2E remain unverified.
- **Dependency finding remains open:** the reported production audit still has two moderate advisories via Sequelize to uuid 8.3.2 and no high/critical findings. Limited direct reachability in the inspected application code is not remediation; the dependency remains flagged until a compatible update is validated and a fresh audit passes.

### Route-registration and ledger-test checkpoint (2026-12-14)

Milin independently reports the backend suite now passes 36/36 and root typecheck/lint/build pass. The Phase 4 transfer/count paths are registered, but no Phase 4 business/runtime acceptance is implied. Sentinel's Phase 3 test cleanup currently deletes `StockMovement` rows; this violates the append-only ledger invariant and the suite must not run until cleanup is redesigned to preserve ledger history (for example, isolated unique fixtures and cleanup of only non-ledger rows, with ledger assertions retained). Nexus/Sentinel were notified to fix and test this. The serial-input migration is still absent per the latest read-only project DB query, so Phase 3 DB workflow acceptance remains pending.

Nexus subsequently reports Phase 4 route handlers are now registered and count posting revalidates serial status, warehouse, location, lot, and one-unit balance under lock; serial resurrection is rejected. This is source/registration evidence only. No DB/runtime behavior test was run, so authorization and race/rollback behavior remain unverified. Dashboard, report, and notification routes are still reported absent for Phase 5.

### Phase 5 source checkpoint (2026-12-14)

Nexus now reports source handlers for dashboard summary/series, 13 report routes, and the current user's notification list/read/read-all; CSV export is available, while XLSX/PDF return explicit 501. Backend typecheck/lint/build pass and the no-DB backend suite reports 51/51. No DB acceptance was run, so query correctness, authorization/data scoping, export contents, and frontend integration remain unverified. This newer source report supersedes the preceding sentence that Phase 5 routes were absent; it does not change the pending status of runtime acceptance.

### Phase 2 live master-data acceptance findings (2026-12-14)

Sentinel reports a live master-data suite result of 1 pass, 10 failures, and 2 skips. Of security relevance, invalid category creation returned 500 rather than a controlled client validation error; this shows source-level schema tests alone did not establish the live request/error boundary. Other reported failures include five detail routes returning 404, incorrect page-size default, acceptance of invalid sort, empty PATCH returning 422 instead of the expected 400, and location routes returning `WAREHOUSE_REQUIRED` for that authorized test fixture. Sentinel reports all exact test fixtures and warehouse grants were cleaned up. Keep live master-data validation and authorization scope open until the backend fixes are rerun against the local API.

The next Sentinel live rerun reports master-data 12/13, with duplicate warehouse-location code still returning 500 rather than 409; fixtures/grants were reportedly cleaned to zero. Phase 5 live read-only requests passed dashboard summary/series and 13 reports, but notification GET returned 500. These are functional/API error-path findings, not accepted features. Also retain Milin's source-review findings: no notification event producer exists, and `categoryId` is not applied to lot-backed aging/expired reports. No DB migration or seeder ran in this QA round.
