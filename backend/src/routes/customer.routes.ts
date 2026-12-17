import { Router } from 'express';
import { QueryTypes } from 'sequelize';
import { attachItemImages } from '../services/order-item-images.service.js';
import { sequelize } from '../config/database.js';
import { HttpError } from '../middlewares/http-error.js';
import { decryptCustomerText, encryptCustomerText, getCustomerCryptoConfig } from '../services/customer-crypto.service.js';
import { createCustomerAuthenticate } from '../middlewares/customer-authenticate.js';
import { requireCookieCsrf } from '../middlewares/require-cookie-csrf.js';
import { CustomerAuthService } from '../services/customer-auth.service.js';

export function createCustomerRouter(customerAuthService: CustomerAuthService): Router {
  const router = Router();
  router.use(createCustomerAuthenticate(customerAuthService));

  router.get('/me', async (req, res, next) => {
    try { res.json({ data: await customerAuthService.getPublicCustomer(req.customer!.customerId) }); } catch (error) { next(error); }
  });

  router.get('/addresses', async (req, res, next) => {
    try {
      const rows = await sequelize.query<Record<string, unknown>>('SELECT id, label, recipient_ciphertext AS recipientCiphertext, phone_ciphertext AS phoneCiphertext, address_ciphertext AS addressCiphertext, province_code AS provinceCode, district_code AS districtCode, subdistrict_code AS subdistrictCode, postal_code AS postalCode, is_default AS isDefault FROM customer_addresses WHERE customer_id = ? ORDER BY is_default DESC, created_at DESC', { replacements: [req.customer!.customerId], type: QueryTypes.SELECT });
      const { encryptionKey } = getCustomerCryptoConfig();
      const data = rows.map((row) => ({ id: String(row.id), label: row.label, recipient: decryptCustomerText(String(row.recipientCiphertext), encryptionKey), phone: decryptCustomerText(String(row.phoneCiphertext), encryptionKey), address: decryptCustomerText(String(row.addressCiphertext), encryptionKey), provinceCode: row.provinceCode, districtCode: row.districtCode, subdistrictCode: row.subdistrictCode, postalCode: row.postalCode, isDefault: Boolean(row.isDefault) }));
      res.json({ data });
    } catch (error) { next(error); }
  });

  router.post('/addresses', requireCookieCsrf, async (req, res, next) => {
    try {
      const body = req.body as Record<string, unknown>;
      const required = ['recipient', 'phone', 'address', 'provinceCode', 'districtCode', 'subdistrictCode', 'postalCode'];
      if (required.some((key) => !String(body[key] ?? '').trim())) throw new HttpError(422, 'VALIDATION_ERROR', 'ข้อมูลที่อยู่ไม่ครบถ้วน');
      const { encryptionKey } = getCustomerCryptoConfig();
      const result = await sequelize.transaction(async (transaction) => {
        if (body.isDefault) await sequelize.query('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?', { replacements: [req.customer!.customerId], transaction });
        const [created] = await sequelize.query('INSERT INTO customer_addresses (customer_id, label, recipient_ciphertext, phone_ciphertext, address_ciphertext, province_code, district_code, subdistrict_code, postal_code, is_default, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)', { replacements: [req.customer!.customerId, String(body.label || 'ที่อยู่จัดส่ง'), encryptCustomerText(String(body.recipient), encryptionKey), encryptCustomerText(String(body.phone), encryptionKey), encryptCustomerText(String(body.address), encryptionKey), String(body.provinceCode), String(body.districtCode), String(body.subdistrictCode), String(body.postalCode), Boolean(body.isDefault)], transaction, type: QueryTypes.INSERT });
        return created;
      });
      res.status(201).json({ data: { id: String(result), isDefault: Boolean(body.isDefault) } });
    } catch (error) { next(error); }
  });

  router.get('/orders', async (req, res, next) => {
    try {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const pageSize = Math.min(50, Math.max(1, Number(req.query.pageSize ?? 10)));
      const offset = (page - 1) * pageSize;
      const orderRows = await sequelize.query<Record<string, unknown> & { id: number }>(`SELECT id, order_no AS orderNo, status, customer_name AS customerName, subtotal, shipping_fee AS shippingFee, total, payment_status AS paymentStatus, tracking_no AS trackingNo, created_at AS createdAt FROM orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?`, { replacements: [req.customer!.customerId, pageSize, offset], type: QueryTypes.SELECT });
      // Up to 3 preview images per order plus the item count, fetched in one query for the page.
      const orderIds = orderRows.map((row) => Number(row.id));
      const lineRows = orderIds.length
        ? await sequelize.query<{ orderId: number; productId: number | null; color: string | null; productName: string; quantity: string }>('SELECT order_id AS orderId, product_id AS productId, color, product_name AS productName, quantity FROM order_items WHERE order_id IN (:orderIds) ORDER BY order_id, id', { replacements: { orderIds }, type: QueryTypes.SELECT })
        : [];
      const linesWithImages = await attachItemImages(lineRows);
      const previews = new Map<number, { images: Array<{ imageUrl: string | null; productName: string }>; itemCount: number }>();
      linesWithImages.forEach((line) => {
        const entry = previews.get(Number(line.orderId)) ?? { images: [], itemCount: 0 };
        entry.itemCount += Number(line.quantity) || 0;
        if (entry.images.length < 3) entry.images.push({ imageUrl: line.imageUrl, productName: line.productName });
        previews.set(Number(line.orderId), entry);
      });
      const lineCounts = new Map<number, number>();
      lineRows.forEach((line) => lineCounts.set(Number(line.orderId), (lineCounts.get(Number(line.orderId)) ?? 0) + 1));
      const rows = orderRows.map(({ id, ...row }) => ({ ...row, previewItems: previews.get(Number(id))?.images ?? [], itemCount: previews.get(Number(id))?.itemCount ?? 0, lineCount: lineCounts.get(Number(id)) ?? 0 }));
      const count = await sequelize.query<{ total: number }>('SELECT COUNT(*) AS total FROM orders WHERE customer_id = ?', { replacements: [req.customer!.customerId], type: QueryTypes.SELECT });
      const totalItems = Number(count[0]?.total ?? 0);
      res.json({ data: rows, meta: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) } });
    } catch (error) { next(error); }
  });

  router.get('/orders/:orderNo', async (req, res, next) => {
    try {
      const orders = await sequelize.query<Record<string, unknown>>('SELECT order_no AS orderNo, status, customer_name AS customerName, customer_phone AS customerPhone, shipping_address AS shippingAddress, province_code AS provinceCode, district_code AS districtCode, subdistrict_code AS subdistrictCode, postal_code AS postalCode, subtotal, shipping_fee AS shippingFee, total, payment_status AS paymentStatus, payment_amount AS paymentAmount, payment_transferred_at AS paymentTransferredAt, payment_slip_data AS paymentSlipData, payment_reject_reason AS paymentRejectReason, tracking_no AS trackingNo, created_at AS createdAt FROM orders WHERE order_no = ? AND customer_id = ? LIMIT 1', { replacements: [req.params.orderNo, req.customer!.customerId], type: QueryTypes.SELECT });
      if (!orders[0]) return res.status(404).json({ error: { code: 'ORDER_NOT_FOUND', message: 'ไม่พบคำสั่งซื้อ' }, requestId: req.requestId });
      const rawItems = await sequelize.query<{ productId: number | null; color: string | null }>('SELECT product_id AS productId, sku, product_name AS productName, color, size, quantity, unit_price AS unitPrice, line_total AS lineTotal FROM order_items WHERE order_id = (SELECT id FROM orders WHERE order_no = ? AND customer_id = ? LIMIT 1) ORDER BY id', { replacements: [req.params.orderNo, req.customer!.customerId], type: QueryTypes.SELECT });
      const items = await attachItemImages(rawItems);
      res.json({ data: { ...orders[0], items } });
    } catch (error) { next(error); }
  });
  return router;
}
