import { createReadStream } from 'node:fs';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import multer from 'multer';
import sharp from 'sharp';
import type { RequestHandler } from 'express';
import type { Transaction } from 'sequelize';
import { HttpError } from '../middlewares/http-error';

const maxBytes = 4 * 1024 * 1024;
const maxPixels = 40_000_000;
const maxDimension = 8192;
const storageRoot = path.resolve(process.env.PRODUCT_UPLOAD_DIR ?? path.join(process.cwd(), '.private-uploads'));
const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: maxBytes, files: 1, fields: 4, parts: 5 },
  fileFilter(_req, file, callback) {
    if (['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) return callback(null, true);
    return callback(new HttpError(415, 'IMAGE_TYPE_NOT_ALLOWED', 'Only JPEG, PNG, and WebP images are accepted'));
  },
});

export const receiveProductImage: RequestHandler = (req, res, next) => {
  parser.single('image')(req, res, (error) => {
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      return next(new HttpError(tooLarge ? 413 : 400, tooLarge ? 'IMAGE_TOO_LARGE' : 'INVALID_IMAGE_UPLOAD', tooLarge ? 'Image must be 4 MB or smaller' : 'Image upload was invalid'));
    }
    return next(error);
  });
};

export async function normalizeProductImage(input: Buffer, claimedMime: string): Promise<{ buffer: Buffer; mime: string; extension: string }> {
  const expected = ({ 'image/jpeg': { format: 'jpeg', extension: 'jpg' }, 'image/png': { format: 'png', extension: 'png' }, 'image/webp': { format: 'webp', extension: 'webp' } } as const)[claimedMime as 'image/jpeg' | 'image/png' | 'image/webp'];
  if (!expected) throw new HttpError(415, 'IMAGE_TYPE_NOT_ALLOWED', 'Only JPEG, PNG, and WebP images are accepted');
  let metadata: sharp.Metadata;
  try {
    metadata = await sharp(input, { limitInputPixels: maxPixels, failOn: 'error', animated: false }).metadata();
  } catch {
    throw new HttpError(415, 'IMAGE_CONTENT_INVALID', 'Image content is invalid or exceeds the supported limits');
  }
  if (metadata.format !== expected.format || !metadata.width || !metadata.height || metadata.width > maxDimension || metadata.height > maxDimension || metadata.width * metadata.height > maxPixels || (metadata.pages ?? 1) > 1) {
    throw new HttpError(415, 'IMAGE_CONTENT_INVALID', 'Image content does not match the declared format or supported limits');
  }
  let buffer: Buffer;
  try {
    buffer = await sharp(input, { limitInputPixels: maxPixels, failOn: 'error', animated: false }).rotate().toFormat(expected.format, expected.format === 'jpeg' ? { quality: 90 } : expected.format === 'webp' ? { quality: 90 } : { compressionLevel: 9 }).toBuffer();
  } catch {
    throw new HttpError(415, 'IMAGE_CONTENT_INVALID', 'Image content could not be safely re-encoded');
  }
  if (buffer.length > maxBytes) throw new HttpError(413, 'IMAGE_TOO_LARGE', 'Processed image must be 4 MB or smaller');
  return { buffer, mime: claimedMime, extension: expected.extension };
}

function filePath(storageKey: string): string {
  if (!/^[a-f0-9-]{36}\.(png|jpg|webp)$/.test(storageKey)) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image was not found');
  const resolved = path.resolve(storageRoot, storageKey);
  if (!resolved.startsWith(`${storageRoot}${path.sep}`)) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image was not found');
  return resolved;
}

function responseData(row: { toJSON: () => unknown }, productId: string) {
  const data = row.toJSON() as Record<string, unknown>;
  return { id: data.id, originalName: data.originalName, mimeType: data.mimeType, sizeBytes: data.sizeBytes, isPrimary: data.isPrimary, url: `/api/v1/products/${productId}/images/${data.id}/download` };
}

export async function unlinkImageBeforeMetadataDelete(
  image: { destroy: () => Promise<unknown> },
  imagePath: string,
  unlinkFile: (path: string) => Promise<void> = unlink,
): Promise<void> {
  await unlinkFile(imagePath).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
  });
  await image.destroy();
}

export const productImagesController = {
  upload: (async (req, res, next) => {
    let savedPath: string | undefined;
    try {
      if (!req.file) throw new HttpError(400, 'IMAGE_REQUIRED', 'Choose an image file');
      const actual = await normalizeProductImage(req.file.buffer, req.file.mimetype);
      const models = await import('../models/index.js');
      const productId = String(req.params.id);
      const image = await models.Product.sequelize!.transaction(async (transaction: Transaction) => {
        const product = await models.Product.findByPk(productId, { transaction, lock: transaction.LOCK.UPDATE });
        if (!product) throw new HttpError(404, 'PRODUCT_NOT_FOUND', 'Product was not found');
        const imageCount = await models.ProductImage.count({ where: { productId }, transaction });
        if (imageCount >= 10) throw new HttpError(409, 'IMAGE_LIMIT_REACHED', 'A product can have up to 10 images');
        const storageKey = `${randomUUID()}.${actual.extension}`;
        savedPath = filePath(storageKey);
        await mkdir(storageRoot, { recursive: true, mode: 0o700 });
        await writeFile(savedPath, actual.buffer, { flag: 'wx', mode: 0o600 });
        const originalName = [...path.basename(req.file!.originalname.replace(/[\\/]/g, '_'))]
          .filter((character) => {
            const codePoint = character.codePointAt(0) ?? 0;
            return codePoint >= 0x20 && codePoint !== 0x7f;
          })
          .join('').slice(0, 255) || 'product-image';
        return models.ProductImage.create({ productId, storageKey, originalName, mimeType: actual.mime, sizeBytes: actual.buffer.length, sortOrder: imageCount, isPrimary: imageCount === 0 }, { transaction });
      });
      res.status(201).json({ data: responseData(image, productId) });
    } catch (error) {
      if (savedPath) await unlink(savedPath).catch(() => undefined);
      next(error);
    }
  }) as RequestHandler,
  download: (async (req, res, next) => {
    try {
      const models = await import('../models/index.js');
      const image = await models.ProductImage.findOne({ where: { id: String(req.params.imageId), productId: String(req.params.id) } });
      if (!image) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image was not found');
      const imagePath = filePath(String(image.get('storageKey')));
      res.type(String(image.get('mimeType')));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Disposition', 'inline; filename="product-image"');
      const stream = createReadStream(imagePath);
      stream.once('error', (error) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return next(new HttpError(404, 'IMAGE_NOT_FOUND', 'Image was not found'));
        return next(error);
      });
      stream.pipe(res);
    } catch (error) { next(error); }
  }) as RequestHandler,
  remove: (async (req, res, next) => {
    try {
      const models = await import('../models/index.js');
      const image = await models.ProductImage.findOne({ where: { id: String(req.params.imageId), productId: String(req.params.id) } });
      if (!image) throw new HttpError(404, 'IMAGE_NOT_FOUND', 'Image was not found');
      const imagePath = filePath(String(image.get('storageKey')));
      // Keep metadata until unlink succeeds so a failed storage operation is retryable.
      await unlinkImageBeforeMetadataDelete(image, imagePath);
      res.status(204).end();
    } catch (error) { next(error); }
  }) as RequestHandler,
};
