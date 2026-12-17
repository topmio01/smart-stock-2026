import { Router } from 'express';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission } from '../middlewares/authorize.js';
import { HttpError } from '../middlewares/http-error.js';
import { createCustomerAuthenticate } from '../middlewares/customer-authenticate.js';
import { requireCookieCsrf } from '../middlewares/require-cookie-csrf.js';
import type { CustomerAuthService } from '../services/customer-auth.service.js';

const statuses = ['PENDING', 'CONFIRMED', 'PACKING', 'SHIPPED', 'DELIVERED', 'CANCELLED'] as const;

export function createOrdersRouter(customerAuthService: CustomerAuthService): Router {
  const router = Router();
  router.post('/', createCustomerAuthenticate(customerAuthService), requireCookieCsrf, async (req, res, next) => {
    try {
      const body = req.body as Record<string, unknown>;
      const required = ['customerName', 'customerPhone', 'shippingAddress', 'provinceCode', 'districtCode', 'subdistrictCode', 'postalCode', 'items'];
      if (required.some((key) => !body[key]) || !Array.isArray(body.items) || !body.items.length) throw new HttpError(422, 'VALIDATION_ERROR', 'Customer, address, and at least one item are required');
      const items = body.items as Array<Record<string, unknown>>;
      if (items.some((item) => !item.slug || !item.name || Number(item.quantity) < 1 || !Number.isFinite(Number(item.price)))) throw new HttpError(422, 'VALIDATION_ERROR', 'Order items are invalid');
      const shippingFee = 40;
      const orderNo = `JFB${Date.now().toString().slice(-8)}`;
      const result = await sequelize.transaction(async (transaction) => {
        const pricedItems: Array<{ id: number; sku: string; name: string; quantity: number; price: number; variantId: number; color: string | null; size: string | null }> = [];
        for (const item of items) {
          const products = await sequelize.query<{ id: number; sku: string; name: string; sellingPrice: string; variantId: number; variantSku: string; color: string | null; size: string | null; availableStock: string }>('SELECT p.id, p.sku, p.name, COALESCE(v.selling_price, p.selling_price) AS sellingPrice, v.id AS variantId, v.sku AS variantSku, v.color, v.size, COALESCE(SUM(ib.quantity_on_hand - ib.quantity_reserved), 0) AS availableStock FROM products p JOIN product_variants v ON v.product_id = p.id LEFT JOIN inventory_balances ib ON ib.variant_id = v.id WHERE p.sku = ? AND p.status = \'ACTIVE\' AND p.deleted_at IS NULL AND v.status = \'ACTIVE\' AND (v.id = ? OR (? IS NULL AND v.color IS NULL AND v.size IS NULL)) GROUP BY p.id, p.sku, p.name, p.selling_price, v.id, v.sku, v.selling_price, v.color, v.size ORDER BY v.id LIMIT 1', { replacements: [String(item.slug), item.variantId ? Number(item.variantId) : null, item.variantId ? Number(item.variantId) : null], transaction, type: QueryTypes.SELECT });
          const product = products[0]; const quantity = Number(item.quantity);
          if (!product || Number(product.availableStock) < quantity) throw new HttpError(422, 'PRODUCT_UNAVAILABLE', `Product ${String(item.name)} is unavailable or out of stock`);
          pricedItems.push({ id: Number(product.id), sku: product.variantSku, name: product.name, quantity, price: Number(product.sellingPrice), variantId: Number(product.variantId), color: product.color, size: product.size });
        }
        const subtotal = pricedItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
        const customerPhone = await customerAuthService.getNormalizedPhone(req.customer!.customerId);
        await sequelize.query('INSERT INTO orders (customer_id, order_no, customer_name, customer_phone, shipping_address, province_code, district_code, subdistrict_code, postal_code, subtotal, shipping_fee, total, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)', { replacements: [req.customer!.customerId, orderNo, body.customerName, customerPhone, body.shippingAddress, body.provinceCode, body.districtCode, body.subdistrictCode, body.postalCode, subtotal, shippingFee, subtotal + shippingFee], transaction });
        const insertedOrders = await sequelize.query<{ id: number }>('SELECT id FROM orders WHERE order_no = ? LIMIT 1', { replacements: [orderNo], transaction, type: QueryTypes.SELECT });
        const orderId = Number(insertedOrders[0]?.id);
        if (!Number.isInteger(orderId) || orderId <= 0) throw new HttpError(500, 'ORDER_CREATE_FAILED', 'ไม่สามารถสร้างเลขที่คำสั่งซื้อได้');
        for (const item of pricedItems) await sequelize.query('INSERT INTO order_items (order_id, product_id, variant_id, sku, product_name, color, size, quantity, unit_price, line_total, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)', { replacements: [orderId, item.id, item.variantId, item.sku, item.name, item.color, item.size, item.quantity, item.price, item.price * item.quantity], transaction });
        return orderId;
      });
      res.status(201).json({ data: { orderNo, id: result, status: 'PENDING' } });
    } catch (error) { next(error); }
  });

  router.post('/:orderNo/payment', createCustomerAuthenticate(customerAuthService), requireCookieCsrf, async (req, res, next) => {
    try {
      const orderNo = String(req.params.orderNo ?? '').trim();
      const slipData = typeof req.body.slipData === 'string' ? req.body.slipData : '';
      const amount = Number(req.body.amount);
      const transferredAt = new Date(String(req.body.transferredAt ?? ''));
      if (!orderNo || !slipData.startsWith('data:image/') || slipData.length > 9_000_000 || !Number.isFinite(amount) || amount <= 0 || Number.isNaN(transferredAt.getTime())) {
        throw new HttpError(422, 'PAYMENT_VALIDATION_ERROR', 'ข้อมูลการชำระเงินหรือสลิปไม่ถูกต้อง');
      }
      const orders = await sequelize.query<{ id: number; paymentStatus: 'PENDING' | 'VERIFYING' | 'PAID' | 'REJECTED' }>('SELECT id, payment_status AS paymentStatus FROM orders WHERE order_no = ? AND customer_id = ? LIMIT 1', { replacements: [orderNo, req.customer!.customerId], type: QueryTypes.SELECT });
      if (!orders.length) throw new HttpError(404, 'ORDER_NOT_FOUND', 'ไม่พบคำสั่งซื้อ');
      const orderId = orders[0]?.id;
      if (!orderId) throw new HttpError(404, 'ORDER_NOT_FOUND', 'ไม่พบคำสั่งซื้อ');
      if (orders[0]?.paymentStatus === 'VERIFYING' || orders[0]?.paymentStatus === 'PAID') throw new HttpError(409, 'PAYMENT_ALREADY_SUBMITTED', 'คำสั่งซื้อนี้ส่งหลักฐานการชำระเงินแล้ว');
      await sequelize.query('UPDATE orders SET payment_status = \'VERIFYING\', payment_amount = ?, payment_transferred_at = ?, payment_slip_data = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', { replacements: [amount, transferredAt, slipData, orderId] });
      res.json({ data: { orderNo, paymentStatus: 'VERIFYING' } });
    } catch (error) { next(error); }
  });

  router.use(authenticate);
  router.get('/', requirePermission('orders.read'), async (req, res, next) => {
    try {
      const page = Math.max(1, Number(req.query.page ?? 1)); const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 20))); const offset = (page - 1) * pageSize;
      const q = String(req.query.q ?? '').trim(); const status = String(req.query.status ?? '').trim();
      const filters = []; const replacements: unknown[] = [];
      if (q) { filters.push('(order_no LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)'); replacements.push(`%${q}%`, `%${q}%`, `%${q}%`); }
      if (status && statuses.includes(status as typeof statuses[number])) { filters.push('status = ?'); replacements.push(status); }
      const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
      const rows = await sequelize.query('SELECT id, order_no AS orderNo, status, customer_name AS customerName, customer_phone AS customerPhone, subtotal, shipping_fee AS shippingFee, total, tracking_no AS trackingNo, created_at AS createdAt FROM orders ' + where + ' ORDER BY created_at DESC LIMIT ? OFFSET ?', { replacements: [...replacements, pageSize, offset], type: QueryTypes.SELECT });
      const countRows = await sequelize.query<{ total: number }>('SELECT COUNT(*) AS total FROM orders ' + where, { replacements, type: QueryTypes.SELECT });
      const totalItems = Number(countRows[0]?.total ?? 0);
      res.json({ data: rows, meta: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) } });
    } catch (error) { next(error); }
  });
  router.get('/:id', requirePermission('orders.read'), async (req, res, next) => {
    try {
      const orders = await sequelize.query('SELECT id, order_no AS orderNo, status, customer_name AS customerName, customer_phone AS customerPhone, shipping_address AS shippingAddress, province_code AS provinceCode, district_code AS districtCode, subdistrict_code AS subdistrictCode, postal_code AS postalCode, subtotal, shipping_fee AS shippingFee, total, tracking_no AS trackingNo, remark, cancelled_reason AS cancelledReason, payment_status AS paymentStatus, payment_amount AS paymentAmount, payment_transferred_at AS paymentTransferredAt, payment_slip_data AS paymentSlipData, created_at AS createdAt, updated_at AS updatedAt FROM orders WHERE id = ?', { replacements: [req.params.id], type: QueryTypes.SELECT });
      if (!orders.length) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found');
      const items = await sequelize.query('SELECT variant_id AS variantId, sku, product_name AS productName, color, size, quantity, unit_price AS unitPrice, line_total AS lineTotal FROM order_items WHERE order_id = ? ORDER BY id', { replacements: [req.params.id], type: QueryTypes.SELECT });
      res.json({ data: { ...orders[0], items } });
    } catch (error) { next(error); }
  });
  router.patch('/:id/status', requirePermission('orders.manage'), async (req, res, next) => {
    try {
      const status = String(req.body.status ?? ''); if (!statuses.includes(status as typeof statuses[number])) throw new HttpError(422, 'VALIDATION_ERROR', 'Invalid order status');
      const fields = ['status = ?']; const values: unknown[] = [status];
      if (req.body.trackingNo !== undefined) { fields.push('tracking_no = ?'); values.push(String(req.body.trackingNo || '').trim() || null); }
      if (req.body.remark !== undefined) { fields.push('remark = ?'); values.push(String(req.body.remark || '').trim() || null); }
      values.push(req.params.id); const [, affected] = await sequelize.query(`UPDATE orders SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, { replacements: values, type: QueryTypes.UPDATE });
      if (!affected) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found');
      res.json({ data: { id: req.params.id, status } });
    } catch (error) { next(error); }
  });
  return router;
}
