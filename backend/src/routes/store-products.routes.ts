import { Router } from 'express';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { HttpError } from '../middlewares/http-error.js';

const select = `SELECT p.id, p.sku, p.barcode, p.name, p.description, p.options, p.selling_price AS sellingPrice, p.status, c.name AS categoryName,
  COALESCE(SUM(ib.quantity_on_hand - ib.quantity_reserved), 0) AS availableStock
  FROM products p LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN inventory_balances ib ON ib.product_id = p.id
  WHERE p.status = 'ACTIVE' AND p.deleted_at IS NULL`;

async function attachVariants(rows: Array<Record<string, unknown>>) {
  if (!rows.length) return rows;
  const ids = rows.map((row) => Number(row.id));
  const variants = await sequelize.query<Record<string, unknown>>(`SELECT v.id AS variantId, v.product_id AS productId, v.sku, v.color, v.size,
    COALESCE(v.selling_price, p.selling_price) AS sellingPrice, COALESCE(SUM(ib.quantity_on_hand - ib.quantity_reserved), 0) AS availableStock
    FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN inventory_balances ib ON ib.variant_id = v.id
    WHERE v.product_id IN (:ids) AND v.status = 'ACTIVE' GROUP BY v.id, v.product_id, v.sku, v.color, v.size, v.selling_price, p.selling_price ORDER BY v.id`, { replacements: { ids }, type: QueryTypes.SELECT });
  const byProduct = new Map<string, Array<Record<string, unknown>>>();
  for (const variant of variants) { const key = String(variant.productId); const list = byProduct.get(key) ?? []; list.push(variant); byProduct.set(key, list); }
  return rows.map((row) => ({ ...row, variants: byProduct.get(String(row.id)) ?? [] }));
}

export function createStoreProductsRouter(): Router {
  const router = Router();
  router.get('/', async (req, res, next) => {
    try {
      const q = String(req.query.q ?? '').trim();
      const where = q ? ` AND (p.name LIKE :q OR p.sku LIKE :q OR p.barcode LIKE :q)` : '';
      const rows = await sequelize.query(`${select}${where} GROUP BY p.id, p.sku, p.barcode, p.name, p.description, p.options, p.selling_price, p.status, c.name ORDER BY p.created_at DESC`, { replacements: q ? { q: `%${q}%` } : {}, type: QueryTypes.SELECT });
      res.json({ data: await attachVariants(rows as Array<Record<string, unknown>>) });
    } catch (error) { next(error); }
  });
  router.get('/:sku', async (req, res, next) => {
    try {
      const rows = await sequelize.query(`${select} AND p.sku = :sku GROUP BY p.id, p.sku, p.barcode, p.name, p.description, p.options, p.selling_price, p.status, c.name`, { replacements: { sku: req.params.sku }, type: QueryTypes.SELECT });
      if (!rows.length) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found');
      res.json({ data: (await attachVariants(rows as Array<Record<string, unknown>>))[0] });
    } catch (error) { next(error); }
  });
  return router;
}
