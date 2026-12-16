import { Op, UniqueConstraintError } from 'sequelize';
import type { RequestHandler } from 'express';
import { HttpError } from '../middlewares/http-error';

function duplicateError(error: unknown): never {
  if (error instanceof UniqueConstraintError) {
    const field = String(error.errors[0]?.path ?? '');
    throw new HttpError(409, field.includes('sku') ? 'SKU_EXISTS' : 'VARIANT_EXISTS', field.includes('sku') ? 'SKU นี้ถูกใช้งานแล้ว' : 'สีและขนาดนี้มีอยู่แล้วในสินค้า');
  }
  throw error;
}

async function findProduct(productId: string) {
  const models = await import('../models/index.js');
  const product = await models.Product.findByPk(productId);
  if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'ไม่พบสินค้า');
  return { models, product };
}

const list: RequestHandler = async (req, res, next) => {
  try {
    const { models, product } = await findProduct(String(req.params.productId));
    const rows = await models.ProductVariant.findAll({ where: { productId: product.get('id') }, order: [['id', 'ASC']] });
    res.json({ data: rows });
  } catch (error) { next(error); }
};

const create: RequestHandler = async (req, res, next) => {
  try {
    const { models, product } = await findProduct(String(req.params.productId));
    const payload = { ...req.body, productId: product.get('id') };
    const duplicate = await models.ProductVariant.findOne({ where: { productId: product.get('id'), color: payload.color ?? null, size: payload.size ?? null } });
    if (duplicate) throw new HttpError(409, 'VARIANT_EXISTS', 'สีและขนาดนี้มีอยู่แล้วในสินค้า');
    const row = await models.ProductVariant.create(payload);
    res.status(201).json({ data: row });
  } catch (error) { try { duplicateError(error); } catch (normalized) { next(normalized); } }
};

const bulkCreate: RequestHandler = async (req, res, next) => {
  try {
    const { models, product } = await findProduct(String(req.params.productId));
    const variants = req.body.variants as Array<Record<string, unknown>>;
    const keys = variants.map((variant) => `${variant.color ?? ''}\u0000${variant.size ?? ''}`);
    if (new Set(keys).size !== keys.length) throw new HttpError(409, 'VARIANT_EXISTS', 'สีและขนาดซ้ำกันในรายการ');
    const existing = await models.ProductVariant.findAll({ where: { productId: product.get('id'), [Op.or]: variants.map((variant) => ({ color: variant.color ?? null, size: variant.size ?? null })) } });
    if (existing.length) throw new HttpError(409, 'VARIANT_EXISTS', 'มีสีหรือขนาดนี้อยู่แล้วในสินค้า');
    const rows = await models.ProductVariant.bulkCreate(variants.map((variant) => ({ ...variant, productId: product.get('id') })));
    res.status(201).json({ data: rows });
  } catch (error) { try { duplicateError(error); } catch (normalized) { next(normalized); } }
};

const update: RequestHandler = async (req, res, next) => {
  try {
    const { models, product } = await findProduct(String(req.params.productId));
    const row = await models.ProductVariant.findOne({ where: { id: req.params.variantId, productId: product.get('id') } });
    if (!row) throw new HttpError(404, 'VARIANT_NOT_FOUND', 'ไม่พบ Variant');
    const payload = req.body as Record<string, unknown>;
    if (payload.color !== undefined || payload.size !== undefined) {
      const duplicate = await models.ProductVariant.findOne({ where: { productId: product.get('id'), color: payload.color ?? row.get('color') ?? null, size: payload.size ?? row.get('size') ?? null, id: { [Op.ne]: row.get('id') } } });
      if (duplicate) throw new HttpError(409, 'VARIANT_EXISTS', 'สีและขนาดนี้มีอยู่แล้วในสินค้า');
    }
    await row.update(payload);
    res.json({ data: row });
  } catch (error) { try { duplicateError(error); } catch (normalized) { next(normalized); } }
};

export const productVariantsController = { list, create, bulkCreate, update };
