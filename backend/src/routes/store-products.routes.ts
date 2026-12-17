import { createReadStream } from 'node:fs';
import { Router } from 'express';
import { QueryTypes } from 'sequelize';
import { sequelize } from '../config/database.js';
import { HttpError } from '../middlewares/http-error.js';
import { filePath as productImagePath } from '../controllers/product-images.controller.js';

const select = `SELECT p.id, p.sku, p.barcode, p.name, p.description, p.options, p.selling_price AS sellingPrice, p.status, c.name AS categoryName,
  COALESCE(SUM(ib.quantity_on_hand - ib.quantity_reserved), 0) AS availableStock
  FROM products p LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN inventory_balances ib ON ib.product_id = p.id
  WHERE p.status = 'ACTIVE' AND p.deleted_at IS NULL`;

const imageUrl = (sku: unknown, imageId: unknown) => `/api/v1/store/products/${encodeURIComponent(String(sku))}/images/${encodeURIComponent(String(imageId))}`;

async function attachVariants(rows: Array<Record<string, unknown>>) {
  if (!rows.length) return rows;
  const ids = rows.map((row) => Number(row.id));
  const variants = await sequelize.query<Record<string, unknown>>(`SELECT v.id AS variantId, v.product_id AS productId, v.sku, v.color, v.size,
    COALESCE(v.selling_price, p.selling_price) AS sellingPrice, COALESCE(SUM(ib.quantity_on_hand - ib.quantity_reserved), 0) AS availableStock
    FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN inventory_balances ib ON ib.variant_id = v.id
    WHERE v.product_id IN (:ids) AND v.status = 'ACTIVE' GROUP BY v.id, v.product_id, v.sku, v.color, v.size, v.selling_price, p.selling_price ORDER BY v.id`, { replacements: { ids }, type: QueryTypes.SELECT });
  // Only image ids are exposed; storage keys and file paths stay private.
  const images = await sequelize.query<{ id: number; productId: number; color: string | null }>(
    'SELECT id, product_id AS productId, color FROM product_images WHERE product_id IN (:ids) ORDER BY product_id, is_primary DESC, sort_order ASC, id ASC',
    { replacements: { ids }, type: QueryTypes.SELECT },
  );
  const byProduct = new Map<string, Array<Record<string, unknown>>>();
  for (const variant of variants) { const key = String(variant.productId); const list = byProduct.get(key) ?? []; list.push(variant); byProduct.set(key, list); }
  const imagesByProduct = new Map<string, Array<{ id: number; color: string | null }>>();
  for (const image of images) { const key = String(image.productId); const list = imagesByProduct.get(key) ?? []; list.push({ id: Number(image.id), color: image.color ?? null }); imagesByProduct.set(key, list); }
  return rows.map((row) => {
    const productImages = (imagesByProduct.get(String(row.id)) ?? []).map((image) => ({ id: image.id, color: image.color, url: imageUrl(row.sku, image.id) }));
    return { ...row, variants: byProduct.get(String(row.id)) ?? [], images: productImages, imageUrl: productImages[0]?.url ?? null };
  });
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

  // Public image for an ACTIVE product. The image must belong to that product, so
  // ids cannot be enumerated to reach images of inactive or deleted products.
  router.get('/:sku/images/:imageId', async (req, res, next) => {
    try {
      const imageId = Number(req.params.imageId);
      if (!Number.isInteger(imageId) || imageId <= 0) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image was not found');
      const rows = await sequelize.query<{ storageKey: string; mimeType: string }>(
        `SELECT i.storage_key AS storageKey, i.mime_type AS mimeType FROM product_images i JOIN products p ON p.id = i.product_id
         WHERE i.id = :imageId AND p.sku = :sku AND p.status = 'ACTIVE' AND p.deleted_at IS NULL LIMIT 1`,
        { replacements: { imageId, sku: req.params.sku }, type: QueryTypes.SELECT },
      );
      const image = rows[0];
      if (!image || !['image/jpeg', 'image/png', 'image/webp'].includes(image.mimeType)) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image was not found');
      const imagePath = productImagePath(image.storageKey);
      res.setHeader('Content-Type', image.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline; filename="product-image"');
      // Image files are immutable (a new upload gets a new id), so they can be cached.
      res.setHeader('Cache-Control', 'public, max-age=86400');
      const stream = createReadStream(imagePath);
      stream.on('error', () => { if (!res.headersSent) next(new HttpError(404, 'IMAGE_NOT_FOUND', 'Image was not found')); else res.destroy(); });
      stream.pipe(res);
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
