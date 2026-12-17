import { randomInt } from 'node:crypto';
import { Router } from 'express';
import { QueryTypes } from 'sequelize';
import type { Transaction } from 'sequelize';
import { sequelize } from '../config/database.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission } from '../middlewares/authorize.js';
import { HttpError } from '../middlewares/http-error.js';
import { createCustomerAuthenticate } from '../middlewares/customer-authenticate.js';
import { requireCookieCsrf } from '../middlewares/require-cookie-csrf.js';
import type { CustomerAuthService } from '../services/customer-auth.service.js';
import { attachItemImages } from '../services/order-item-images.service.js';

const statuses = ['PENDING', 'CONFIRMED', 'PACKING', 'SHIPPED', 'DELIVERED', 'CANCELLED'] as const;
type OrderStatus = typeof statuses[number];
type PaymentStatus = 'PENDING' | 'VERIFYING' | 'PAID' | 'REJECTED';

export const SHIPPING_FEE = 40;
export const MAX_LINE_QUANTITY = 99;
const MAX_ORDER_LINES = 50;
const SLIP_MAX_LENGTH = 2_000_000; // browser compresses slips to <= ~1.5 MB data URL

// Allowed order status transitions. DELIVERED and CANCELLED are terminal.
export const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  PENDING: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PACKING', 'CANCELLED'],
  PACKING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
};
// Status changes that require a verified payment first.
const REQUIRES_PAID: readonly OrderStatus[] = ['CONFIRMED', 'PACKING', 'SHIPPED', 'DELIVERED'];

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

// Money is handled in integer satang to avoid floating-point drift.
const toSatang = (value: unknown) => Math.round(Number(value) * 100);
const fromSatang = (value: number) => (value / 100).toFixed(2);

function newOrderNo(now = new Date()): string {
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 8; i += 1) suffix += alphabet[randomInt(alphabet.length)];
  return `JFB${ymd}${suffix}`;
}

type CartLine = { slug: string; variantId: number | null; name: string; quantity: number };

export function normalizeItems(raw: unknown): CartLine[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ORDER_LINES) throw new HttpError(422, 'VALIDATION_ERROR', 'Order items are invalid');
  // Merge duplicate lines of the same product/variant so stock is checked on the combined quantity.
  const merged = new Map<string, CartLine>();
  for (const entry of raw as Array<Record<string, unknown>>) {
    const slug = typeof entry?.slug === 'string' ? entry.slug.trim() : '';
    const quantity = Number(entry?.quantity);
    const variantId = entry?.variantId === undefined || entry?.variantId === null || entry?.variantId === '' ? null : Number(entry.variantId);
    if (!slug || !Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY || (variantId !== null && (!Number.isInteger(variantId) || variantId <= 0))) {
      throw new HttpError(422, 'VALIDATION_ERROR', 'Order items are invalid');
    }
    const key = `${slug}:${variantId ?? 'default'}`;
    const found = merged.get(key);
    if (found) found.quantity += quantity;
    else merged.set(key, { slug, variantId, name: String(entry.name ?? slug), quantity });
  }
  for (const line of merged.values()) if (line.quantity > MAX_LINE_QUANTITY) throw new HttpError(422, 'VALIDATION_ERROR', 'Order quantity exceeds the per-item limit');
  return [...merged.values()];
}

async function assertThaiAddress(body: Record<string, unknown>, transaction: Transaction) {
  const rows = await sequelize.query<{ ok: number }>(
    `SELECT 1 AS ok FROM thai_subdistricts s
     JOIN thai_districts d ON d.code = s.district_code
     JOIN thai_postal_codes pc ON pc.subdistrict_code = s.code
     WHERE s.code = ? AND d.code = ? AND d.province_code = ? AND pc.postal_code = ? LIMIT 1`,
    { replacements: [String(body.subdistrictCode), String(body.districtCode), String(body.provinceCode), String(body.postalCode)], transaction, type: QueryTypes.SELECT },
  );
  if (!rows.length) throw new HttpError(422, 'ADDRESS_INVALID', 'ที่อยู่จัดส่งไม่ถูกต้อง');
}

// Reserve stock across balance rows of a variant, locking them first.
async function reserveStock(transaction: Transaction, orderId: number, orderItemId: number, variantId: number, quantity: number, label: string) {
  const balances = await sequelize.query<{ id: number; available: string }>(
    'SELECT id, quantity_on_hand - quantity_reserved AS available FROM inventory_balances WHERE variant_id = ? AND quantity_on_hand > quantity_reserved ORDER BY id FOR UPDATE',
    { replacements: [variantId], transaction, type: QueryTypes.SELECT },
  );
  let remaining = quantity;
  for (const balance of balances) {
    if (remaining <= 0) break;
    const take = Math.min(remaining, Math.floor(Number(balance.available)));
    if (take <= 0) continue;
    await sequelize.query('UPDATE inventory_balances SET quantity_reserved = quantity_reserved + ?, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?', { replacements: [take, balance.id], transaction });
    await sequelize.query('INSERT INTO order_reservations (order_id, order_item_id, balance_id, quantity, created_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)', { replacements: [orderId, orderItemId, balance.id, take], transaction });
    remaining -= take;
  }
  if (remaining > 0) throw new HttpError(422, 'PRODUCT_UNAVAILABLE', `Product ${label} is unavailable or out of stock`);
}

async function releaseReservations(transaction: Transaction, orderId: number) {
  const reservations = await sequelize.query<{ id: number; balanceId: number; quantity: string }>(
    'SELECT r.id, r.balance_id AS balanceId, r.quantity FROM order_reservations r WHERE r.order_id = ? AND r.released_at IS NULL AND r.consumed_at IS NULL ORDER BY r.balance_id FOR UPDATE',
    { replacements: [orderId], transaction, type: QueryTypes.SELECT },
  );
  for (const reservation of reservations) {
    await sequelize.query('SELECT id FROM inventory_balances WHERE id = ? FOR UPDATE', { replacements: [reservation.balanceId], transaction });
    await sequelize.query('UPDATE inventory_balances SET quantity_reserved = GREATEST(quantity_reserved - ?, 0), version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?', { replacements: [reservation.quantity, reservation.balanceId], transaction });
    await sequelize.query('UPDATE order_reservations SET released_at = CURRENT_TIMESTAMP WHERE id = ?', { replacements: [reservation.id], transaction });
  }
}

// Turns an order's reservations into a real, ledgered stock-out when it ships.
// The ledger requires every movement to belong to a stock document, so one
// APPROVED STOCK_OUT document is created per warehouse, referencing the order.
async function postOrderStockOut(transaction: Transaction, order: { id: number; orderNo: string }, actorId: string, requestId: string) {
  const reservations = await sequelize.query<{ id: number; orderItemId: number; balanceId: number; quantity: string; productId: number; variantId: number | null; warehouseId: number; locationId: number | null; lotId: number | null; serialId: number | null; onHand: string; reserved: string; averageUnitCost: string; version: number }>(
    `SELECT r.id, r.order_item_id AS orderItemId, r.balance_id AS balanceId, r.quantity,
            b.product_id AS productId, b.variant_id AS variantId, b.warehouse_id AS warehouseId, b.location_id AS locationId, b.lot_id AS lotId, b.serial_id AS serialId,
            b.quantity_on_hand AS onHand, b.quantity_reserved AS reserved, b.average_unit_cost AS averageUnitCost, b.version
     FROM order_reservations r JOIN inventory_balances b ON b.id = r.balance_id
     WHERE r.order_id = ? AND r.released_at IS NULL AND r.consumed_at IS NULL
     ORDER BY b.warehouse_id, b.id FOR UPDATE`,
    { replacements: [order.id], transaction, type: QueryTypes.SELECT },
  );
  if (!reservations.length) throw new HttpError(409, 'NO_RESERVED_STOCK', 'ไม่พบสต็อกที่จองไว้สำหรับออเดอร์นี้ จึงตัดสต็อกไม่ได้');

  const byWarehouse = new Map<number, typeof reservations>();
  for (const row of reservations) byWarehouse.set(row.warehouseId, [...(byWarehouse.get(row.warehouseId) ?? []), row]);
  // Balance rows can repeat across reservations; track the running quantity per row.
  const running = new Map<number, { onHand: number; reserved: number }>();
  const documentIds: number[] = [];

  for (const [warehouseId, rows] of byWarehouse) {
    const documentNumber = `SO-${order.orderNo}-${warehouseId}`.slice(0, 40);
    await sequelize.query(
      `INSERT INTO stock_documents (document_number, document_type, status, warehouse_id, reference_number, transaction_date, reason, remark, created_by, approved_by, approved_at, submitted_at, version, created_at, updated_at)
       VALUES (?, 'STOCK_OUT', 'APPROVED', ?, ?, CURRENT_TIMESTAMP, 'SALE', ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      { replacements: [documentNumber, warehouseId, order.orderNo, `ตัดสต็อกอัตโนมัติจากออเดอร์ ${order.orderNo}`, actorId, actorId], transaction },
    );
    const docRows = await sequelize.query<{ id: number }>('SELECT id FROM stock_documents WHERE document_number = ? LIMIT 1', { replacements: [documentNumber], transaction, type: QueryTypes.SELECT });
    const documentId = Number(docRows[0]?.id);
    documentIds.push(documentId);

    let lineNumber = 0;
    for (const row of rows) {
      lineNumber += 1;
      const quantity = Number(row.quantity);
      const state = running.get(row.balanceId) ?? { onHand: Number(row.onHand), reserved: Number(row.reserved) };
      const before = state.onHand;
      const after = before - quantity;
      if (after < 0 || state.reserved < quantity) throw new HttpError(409, 'INSUFFICIENT_STOCK', 'สต็อกในคลังไม่พอสำหรับตัดสต็อก กรุณาตรวจสอบยอดคงเหลือ');
      state.onHand = after; state.reserved -= quantity; running.set(row.balanceId, state);

      await sequelize.query(
        `INSERT INTO stock_document_items (document_id, line_number, product_id, variant_id, location_id, lot_id, serial_id, quantity, unit_cost, remark, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
        { replacements: [documentId, lineNumber, row.productId, row.variantId, row.locationId, row.lotId, row.serialId, quantity, row.averageUnitCost, `Order ${order.orderNo}`], transaction },
      );
      const itemRows = await sequelize.query<{ id: number }>('SELECT id FROM stock_document_items WHERE document_id = ? AND line_number = ? LIMIT 1', { replacements: [documentId, lineNumber], transaction, type: QueryTypes.SELECT });
      const documentItemId = Number(itemRows[0]?.id);

      await sequelize.query(
        'UPDATE inventory_balances SET quantity_on_hand = quantity_on_hand - ?, quantity_reserved = quantity_reserved - ?, version = version + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
        { replacements: [quantity, quantity, row.balanceId], transaction },
      );
      await sequelize.query(
        `INSERT INTO stock_movements (movement_key, movement_type, product_id, variant_id, warehouse_id, location_id, lot_id, serial_id, stock_document_id, stock_document_item_id, quantity, balance_before, balance_after, unit_cost, average_cost_after, created_by, transaction_date, remark, created_at)
         VALUES (?, 'STOCK_OUT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, ?, CURRENT_TIMESTAMP)`,
        { replacements: [`order:${order.id}:reservation:${row.id}:out`, row.productId, row.variantId, warehouseId, row.locationId, row.lotId, row.serialId, documentId, documentItemId, quantity, before, after, row.averageUnitCost, row.averageUnitCost, actorId, `Order ${order.orderNo}`], transaction },
      );
      if (row.serialId) {
        await sequelize.query("UPDATE inventory_serials SET status = 'SOLD', warehouse_id = NULL, location_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?", { replacements: [row.serialId], transaction });
      }
      await sequelize.query('UPDATE order_reservations SET consumed_at = CURRENT_TIMESTAMP, stock_document_id = ? WHERE id = ?', { replacements: [documentId, row.id], transaction });
    }
    await sequelize.query(
      'INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, request_id, created_at) VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)',
      { replacements: [actorId, 'INVENTORY_POSTED', 'stock_documents', String(documentId), requestId], transaction },
    );
  }
  return documentIds;
}

export function createOrdersRouter(customerAuthService: CustomerAuthService): Router {
  const router = Router();

  router.post('/', createCustomerAuthenticate(customerAuthService), requireCookieCsrf, async (req, res, next) => {
    try {
      const body = req.body as Record<string, unknown>;
      const required = ['customerName', 'shippingAddress', 'provinceCode', 'districtCode', 'subdistrictCode', 'postalCode'];
      if (required.some((key) => typeof body[key] !== 'string' || !String(body[key]).trim())) throw new HttpError(422, 'VALIDATION_ERROR', 'Customer, address, and at least one item are required');
      if (String(body.customerName).length > 160 || String(body.shippingAddress).length > 2000) throw new HttpError(422, 'VALIDATION_ERROR', 'Customer or address is too long');
      const lines = normalizeItems(body.items);

      const result = await sequelize.transaction(async (transaction) => {
        await assertThaiAddress(body, transaction);
        const priced: Array<{ productId: number; variantId: number; sku: string; name: string; color: string | null; size: string | null; quantity: number; unitSatang: number }> = [];
        for (const line of lines) {
          const products = await sequelize.query<{ id: number; name: string; sellingPrice: string; variantId: number; variantSku: string; color: string | null; size: string | null }>(
            `SELECT p.id, p.name, COALESCE(v.selling_price, p.selling_price) AS sellingPrice, v.id AS variantId, v.sku AS variantSku, v.color, v.size
             FROM products p JOIN product_variants v ON v.product_id = p.id
             WHERE p.sku = ? AND p.status = 'ACTIVE' AND p.deleted_at IS NULL AND v.status = 'ACTIVE'
               AND (v.id = ? OR (? IS NULL AND v.color IS NULL AND v.size IS NULL))
             ORDER BY v.id LIMIT 1`,
            { replacements: [line.slug, line.variantId, line.variantId], transaction, type: QueryTypes.SELECT },
          );
          const product = products[0];
          if (!product || product.sellingPrice === null) throw new HttpError(422, 'PRODUCT_UNAVAILABLE', `Product ${line.name} is unavailable or out of stock`);
          priced.push({ productId: Number(product.id), variantId: Number(product.variantId), sku: product.variantSku, name: product.name, color: product.color, size: product.size, quantity: line.quantity, unitSatang: toSatang(product.sellingPrice) });
        }
        const subtotalSatang = priced.reduce((sum, item) => sum + item.unitSatang * item.quantity, 0);
        const shippingSatang = SHIPPING_FEE * 100;
        const totalSatang = subtotalSatang + shippingSatang;
        const customerPhone = await customerAuthService.getNormalizedPhone(req.customer!.customerId);

        let orderNo = '';
        let orderId = 0;
        for (let attempt = 0; attempt < 3 && !orderId; attempt += 1) {
          orderNo = newOrderNo();
          const exists = await sequelize.query('SELECT id FROM orders WHERE order_no = ? LIMIT 1', { replacements: [orderNo], transaction, type: QueryTypes.SELECT });
          if (exists.length) continue;
          await sequelize.query(
            'INSERT INTO orders (customer_id, order_no, customer_name, customer_phone, shipping_address, province_code, district_code, subdistrict_code, postal_code, subtotal, shipping_fee, total, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)',
            { replacements: [req.customer!.customerId, orderNo, String(body.customerName).trim(), customerPhone, String(body.shippingAddress).trim(), body.provinceCode, body.districtCode, body.subdistrictCode, body.postalCode, fromSatang(subtotalSatang), fromSatang(shippingSatang), fromSatang(totalSatang)], transaction },
          );
          const inserted = await sequelize.query<{ id: number }>('SELECT id FROM orders WHERE order_no = ? LIMIT 1', { replacements: [orderNo], transaction, type: QueryTypes.SELECT });
          orderId = Number(inserted[0]?.id ?? 0);
        }
        if (!orderId) throw new HttpError(500, 'ORDER_CREATE_FAILED', 'ไม่สามารถสร้างเลขที่คำสั่งซื้อได้');

        const items = [];
        for (const item of priced) {
          const lineSatang = item.unitSatang * item.quantity;
          await sequelize.query(
            'INSERT INTO order_items (order_id, product_id, variant_id, sku, product_name, color, size, quantity, unit_price, line_total, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)',
            { replacements: [orderId, item.productId, item.variantId, item.sku, item.name, item.color, item.size, item.quantity, fromSatang(item.unitSatang), fromSatang(lineSatang)], transaction },
          );
          const itemRows = await sequelize.query<{ id: number }>('SELECT id FROM order_items WHERE order_id = ? AND variant_id = ? ORDER BY id DESC LIMIT 1', { replacements: [orderId, item.variantId], transaction, type: QueryTypes.SELECT });
          await reserveStock(transaction, orderId, Number(itemRows[0]?.id), item.variantId, item.quantity, item.name);
          items.push({ sku: item.sku, name: item.name, color: item.color, size: item.size, quantity: item.quantity, unitPrice: fromSatang(item.unitSatang), lineTotal: fromSatang(lineSatang) });
        }
        return { id: orderId, orderNo, subtotal: fromSatang(subtotalSatang), shippingFee: fromSatang(shippingSatang), total: fromSatang(totalSatang), items };
      });
      res.status(201).json({ data: { ...result, status: 'PENDING', paymentStatus: 'PENDING' } });
    } catch (error) { next(error); }
  });

  router.post('/:orderNo/payment', createCustomerAuthenticate(customerAuthService), requireCookieCsrf, async (req, res, next) => {
    try {
      const orderNo = String(req.params.orderNo ?? '').trim();
      const slipData = typeof req.body.slipData === 'string' ? req.body.slipData : '';
      const amount = Number(req.body.amount);
      const transferredAt = new Date(String(req.body.transferredAt ?? ''));
      const slipOk = /^data:image\/(jpeg|png|webp);base64,/.test(slipData) && slipData.length <= SLIP_MAX_LENGTH;
      if (!orderNo || !slipOk || !Number.isFinite(amount) || amount <= 0 || Number.isNaN(transferredAt.getTime()) || transferredAt.getTime() > Date.now() + 5 * 60_000) {
        throw new HttpError(422, 'PAYMENT_VALIDATION_ERROR', 'ข้อมูลการชำระเงินหรือสลิปไม่ถูกต้อง');
      }
      await sequelize.transaction(async (transaction) => {
        const orders = await sequelize.query<{ id: number; status: OrderStatus; paymentStatus: PaymentStatus; total: string }>(
          'SELECT id, status, payment_status AS paymentStatus, total FROM orders WHERE order_no = ? AND customer_id = ? LIMIT 1 FOR UPDATE',
          { replacements: [orderNo, req.customer!.customerId], transaction, type: QueryTypes.SELECT },
        );
        const order = orders[0];
        if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'ไม่พบคำสั่งซื้อ');
        if (order.status !== 'PENDING') throw new HttpError(409, 'ORDER_NOT_PAYABLE', 'คำสั่งซื้อนี้ไม่อยู่ในสถานะที่ชำระเงินได้');
        if (order.paymentStatus === 'VERIFYING' || order.paymentStatus === 'PAID') throw new HttpError(409, 'PAYMENT_ALREADY_SUBMITTED', 'คำสั่งซื้อนี้ส่งหลักฐานการชำระเงินแล้ว');
        if (toSatang(amount) !== toSatang(order.total)) throw new HttpError(422, 'PAYMENT_AMOUNT_MISMATCH', `ยอดโอนต้องเท่ากับยอดคำสั่งซื้อ ${Number(order.total).toFixed(2)} บาท`);
        await sequelize.query(
          "UPDATE orders SET payment_status = 'VERIFYING', payment_amount = ?, payment_transferred_at = ?, payment_slip_data = ?, payment_reviewed_at = NULL, payment_reviewed_by = NULL, payment_reject_reason = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
          { replacements: [fromSatang(toSatang(amount)), transferredAt, slipData, order.id], transaction },
        );
      });
      res.json({ data: { orderNo, paymentStatus: 'VERIFYING' } });
    } catch (error) { next(error); }
  });

  router.use(authenticate);

  router.get('/', requirePermission('orders.read'), async (req, res, next) => {
    try {
      const page = Math.max(1, Math.floor(Number(req.query.page ?? 1)) || 1); const pageSize = Math.min(100, Math.max(1, Math.floor(Number(req.query.pageSize ?? 20)) || 20)); const offset = (page - 1) * pageSize;
      const q = String(req.query.q ?? '').trim(); const status = String(req.query.status ?? '').trim(); const paymentStatus = String(req.query.paymentStatus ?? '').trim();
      const filters = []; const replacements: unknown[] = [];
      if (q) { filters.push('(order_no LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)'); replacements.push(`%${q}%`, `%${q}%`, `%${q}%`); }
      if (status && statuses.includes(status as OrderStatus)) { filters.push('status = ?'); replacements.push(status); }
      if (['PENDING', 'VERIFYING', 'PAID', 'REJECTED'].includes(paymentStatus)) { filters.push('payment_status = ?'); replacements.push(paymentStatus); }
      // Work queues used by the admin tabs; they combine order and payment status.
      const queue = String(req.query.queue ?? '').trim();
      if (queue === 'verifying') filters.push("payment_status = 'VERIFYING' AND status <> 'CANCELLED'");
      else if (queue === 'toConfirm') filters.push("status = 'PENDING' AND payment_status = 'PAID'");
      else if (queue === 'awaitingPayment') filters.push("status = 'PENDING' AND payment_status IN ('PENDING', 'REJECTED')");
      const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
      const orderRows = await sequelize.query<Record<string, unknown> & { id: number }>('SELECT id, order_no AS orderNo, status, payment_status AS paymentStatus, customer_name AS customerName, customer_phone AS customerPhone, subtotal, shipping_fee AS shippingFee, total, tracking_no AS trackingNo, created_at AS createdAt FROM orders ' + where + ' ORDER BY created_at DESC LIMIT ? OFFSET ?', { replacements: [...replacements, pageSize, offset], type: QueryTypes.SELECT });
      // Up to 3 preview images per order plus item counts, in one query for the whole page.
      const orderIds = orderRows.map((row) => Number(row.id));
      const lineRows = orderIds.length
        ? await sequelize.query<{ orderId: number; productId: number | null; color: string | null; productName: string; quantity: string }>('SELECT order_id AS orderId, product_id AS productId, color, product_name AS productName, quantity FROM order_items WHERE order_id IN (:orderIds) ORDER BY order_id, id', { replacements: { orderIds }, type: QueryTypes.SELECT })
        : [];
      const previews = new Map<number, { previewItems: Array<{ imageUrl: string | null; productName: string }>; itemCount: number; lineCount: number }>();
      for (const line of await attachItemImages(lineRows)) {
        const entry = previews.get(Number(line.orderId)) ?? { previewItems: [], itemCount: 0, lineCount: 0 };
        entry.itemCount += Number(line.quantity) || 0; entry.lineCount += 1;
        if (entry.previewItems.length < 3) entry.previewItems.push({ imageUrl: line.imageUrl, productName: line.productName });
        previews.set(Number(line.orderId), entry);
      }
      const rows = orderRows.map((row) => ({ ...row, ...(previews.get(Number(row.id)) ?? { previewItems: [], itemCount: 0, lineCount: 0 }) }));
      const countRows = await sequelize.query<{ total: number }>('SELECT COUNT(*) AS total FROM orders ' + where, { replacements, type: QueryTypes.SELECT });
      const totalItems = Number(countRows[0]?.total ?? 0);
      res.json({ data: rows, meta: { page, pageSize, totalItems, totalPages: Math.ceil(totalItems / pageSize) } });
    } catch (error) { next(error); }
  });

  // Counts for the admin queue tabs, in one query. Declared before '/:id'.
  router.get('/summary', requirePermission('orders.read'), async (_req, res, next) => {
    try {
      const rows = await sequelize.query<Record<string, string | number | null>>(
        `SELECT COUNT(*) AS allCount,
          SUM(payment_status = 'VERIFYING' AND status <> 'CANCELLED') AS verifying,
          SUM(status = 'PENDING' AND payment_status = 'PAID') AS toConfirm,
          SUM(status = 'PENDING' AND payment_status IN ('PENDING', 'REJECTED')) AS awaitingPayment,
          SUM(status = 'CONFIRMED') AS confirmed,
          SUM(status = 'PACKING') AS packing,
          SUM(status = 'SHIPPED') AS shipped,
          SUM(status = 'DELIVERED') AS delivered,
          SUM(status = 'CANCELLED') AS cancelled,
          COALESCE(SUM(CASE WHEN status <> 'CANCELLED' AND payment_status = 'PAID' AND created_at >= CURRENT_DATE THEN total END), 0) AS paidToday
         FROM orders`,
        { type: QueryTypes.SELECT },
      );
      const row = rows[0] ?? {};
      const num = (key: string) => Number(row[key] ?? 0);
      res.json({ data: { all: num('allCount'), verifying: num('verifying'), toConfirm: num('toConfirm'), awaitingPayment: num('awaitingPayment'), confirmed: num('confirmed'), packing: num('packing'), shipped: num('shipped'), delivered: num('delivered'), cancelled: num('cancelled'), paidToday: Number(row.paidToday ?? 0).toFixed(2) } });
    } catch (error) { next(error); }
  });

  router.get('/:id', requirePermission('orders.read'), async (req, res, next) => {
    try {
      const orders = await sequelize.query<Record<string, unknown>>('SELECT id, order_no AS orderNo, status, customer_name AS customerName, customer_phone AS customerPhone, shipping_address AS shippingAddress, province_code AS provinceCode, district_code AS districtCode, subdistrict_code AS subdistrictCode, postal_code AS postalCode, subtotal, shipping_fee AS shippingFee, total, tracking_no AS trackingNo, remark, cancelled_reason AS cancelledReason, payment_status AS paymentStatus, payment_amount AS paymentAmount, payment_transferred_at AS paymentTransferredAt, payment_slip_data AS paymentSlipData, payment_reviewed_at AS paymentReviewedAt, payment_reject_reason AS paymentRejectReason, created_at AS createdAt, updated_at AS updatedAt, (SELECT name_th FROM thai_provinces WHERE code = orders.province_code) AS provinceName, (SELECT name_th FROM thai_districts WHERE code = orders.district_code) AS districtName, (SELECT name_th FROM thai_subdistricts WHERE code = orders.subdistrict_code) AS subdistrictName FROM orders WHERE id = ?', { replacements: [req.params.id], type: QueryTypes.SELECT });
      if (!orders.length) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found');
      const order = orders[0]!;
      const rawItems = await sequelize.query<{ productId: number | null; color: string | null }>('SELECT product_id AS productId, variant_id AS variantId, sku, product_name AS productName, color, size, quantity, unit_price AS unitPrice, line_total AS lineTotal FROM order_items WHERE order_id = ? ORDER BY id', { replacements: [req.params.id], type: QueryTypes.SELECT });
      const items = await attachItemImages(rawItems);
      res.json({ data: { ...order, allowedTransitions: ORDER_TRANSITIONS[order.status as OrderStatus] ?? [], items } });
    } catch (error) { next(error); }
  });

  // Admin approves or rejects the submitted slip.
  router.patch('/:id/payment', requirePermission('orders.manage'), async (req, res, next) => {
    try {
      const decision = String(req.body.decision ?? '');
      const reason = String(req.body.reason ?? '').trim();
      if (decision !== 'APPROVE' && decision !== 'REJECT') throw new HttpError(422, 'VALIDATION_ERROR', 'decision must be APPROVE or REJECT');
      if (decision === 'REJECT' && !reason) throw new HttpError(422, 'VALIDATION_ERROR', 'กรุณาระบุเหตุผลที่ปฏิเสธสลิป');
      const result = await sequelize.transaction(async (transaction) => {
        const orders = await sequelize.query<{ id: number; status: OrderStatus; paymentStatus: PaymentStatus }>('SELECT id, status, payment_status AS paymentStatus FROM orders WHERE id = ? FOR UPDATE', { replacements: [req.params.id], transaction, type: QueryTypes.SELECT });
        const order = orders[0];
        if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found');
        if (order.paymentStatus !== 'VERIFYING') throw new HttpError(409, 'PAYMENT_NOT_VERIFYING', 'คำสั่งซื้อนี้ไม่มีสลิปที่รอตรวจสอบ');
        if (order.status === 'CANCELLED') throw new HttpError(409, 'ORDER_CANCELLED', 'คำสั่งซื้อนี้ถูกยกเลิกแล้ว');
        const paymentStatus: PaymentStatus = decision === 'APPROVE' ? 'PAID' : 'REJECTED';
        await sequelize.query('UPDATE orders SET payment_status = ?, payment_reviewed_at = CURRENT_TIMESTAMP, payment_reviewed_by = ?, payment_reject_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', { replacements: [paymentStatus, req.auth?.userId ?? null, decision === 'REJECT' ? reason.slice(0, 500) : null, order.id], transaction });
        return { id: order.id, paymentStatus };
      });
      res.json({ data: result });
    } catch (error) { next(error); }
  });

  router.patch('/:id/status', requirePermission('orders.manage'), async (req, res, next) => {
    try {
      const status = String(req.body.status ?? '') as OrderStatus;
      if (!statuses.includes(status)) throw new HttpError(422, 'VALIDATION_ERROR', 'Invalid order status');
      const result = await sequelize.transaction(async (transaction) => {
        const orders = await sequelize.query<{ id: number; orderNo: string; status: OrderStatus; paymentStatus: PaymentStatus; trackingNo: string | null }>('SELECT id, order_no AS orderNo, status, payment_status AS paymentStatus, tracking_no AS trackingNo FROM orders WHERE id = ? FOR UPDATE', { replacements: [req.params.id], transaction, type: QueryTypes.SELECT });
        const order = orders[0];
        if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order was not found');
        if (!canTransition(order.status, status)) throw new HttpError(409, 'INVALID_STATUS_TRANSITION', `ไม่สามารถเปลี่ยนสถานะจาก ${order.status} เป็น ${status} ได้`);
        if (REQUIRES_PAID.includes(status) && order.paymentStatus !== 'PAID') throw new HttpError(409, 'PAYMENT_NOT_VERIFIED', 'ต้องตรวจสอบการชำระเงินให้เรียบร้อยก่อน');
        const trackingNo = req.body.trackingNo !== undefined ? String(req.body.trackingNo || '').trim().slice(0, 100) || null : order.trackingNo;
        if (status === 'SHIPPED' && !trackingNo) throw new HttpError(422, 'TRACKING_REQUIRED', 'กรุณาระบุเลขพัสดุก่อนเปลี่ยนเป็นจัดส่งแล้ว');
        const cancelledReason = status === 'CANCELLED' ? String(req.body.cancelledReason ?? req.body.remark ?? '').trim().slice(0, 500) || null : undefined;

        const fields = ['status = ?', 'tracking_no = ?']; const values: unknown[] = [status, trackingNo];
        if (req.body.remark !== undefined) { fields.push('remark = ?'); values.push(String(req.body.remark || '').trim().slice(0, 500) || null); }
        if (cancelledReason !== undefined) { fields.push('cancelled_reason = ?'); values.push(cancelledReason); }
        if (status === 'SHIPPED') fields.push('shipped_at = CURRENT_TIMESTAMP');
        values.push(order.id);
        await sequelize.query(`UPDATE orders SET ${fields.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, { replacements: values, transaction });
        // Cancelling returns reserved stock; shipping turns the reservation into a ledgered
        // STOCK_OUT. Both run in this transaction, so any failure rolls the status back too.
        if (status === 'CANCELLED') await releaseReservations(transaction, order.id);
        let stockDocumentIds: number[] = [];
        if (status === 'SHIPPED') {
          const actorId = req.auth?.userId;
          if (!actorId) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication required');
          stockDocumentIds = await postOrderStockOut(transaction, { id: order.id, orderNo: order.orderNo }, actorId, String(req.requestId ?? ''));
        }
        return { id: order.id, status, allowedTransitions: ORDER_TRANSITIONS[status], stockDocumentIds };
      });
      res.json({ data: result });
    } catch (error) { next(error); }
  });

  return router;
}
