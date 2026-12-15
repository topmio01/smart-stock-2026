import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import { normalizeProductImage, unlinkImageBeforeMetadataDelete } from '../../src/controllers/product-images.controller';

describe('private product image content validation', () => {
  it('decodes, validates, and re-encodes real JPEG, PNG, and WebP images', async () => {
    for (const format of ['jpeg', 'png', 'webp'] as const) {
      const input = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#35a7ff' } }).toFormat(format).toBuffer();
      const normalized = await normalizeProductImage(input, `image/${format}`);
      const result = await sharp(normalized.buffer).metadata();
      assert.equal(normalized.mime, `image/${format}`);
      assert.equal(normalized.extension, format === 'jpeg' ? 'jpg' : format);
      assert.equal(result.format, format);
      assert.equal(result.width, 2);
      assert.equal(result.height, 2);
    }
  });

  it('rejects truncated, mismatched, unsupported, and oversized images', async () => {
    await assert.rejects(normalizeProductImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png'), { code: 'IMAGE_CONTENT_INVALID' });
    const png = await sharp({ create: { width: 1, height: 1, channels: 3, background: '#fff' } }).png().toBuffer();
    await assert.rejects(normalizeProductImage(png, 'image/jpeg'), { code: 'IMAGE_CONTENT_INVALID' });
    await assert.rejects(normalizeProductImage(png, 'image/svg+xml'), { code: 'IMAGE_TYPE_NOT_ALLOWED' });
    const wide = await sharp({ create: { width: 8193, height: 1, channels: 3, background: '#fff' } }).png().toBuffer();
    await assert.rejects(normalizeProductImage(wide, 'image/png'), { code: 'IMAGE_CONTENT_INVALID' });
  });

  it('keeps image metadata when file cleanup fails so deletion can be retried', async () => {
    let destroyCalls = 0;
    const image = { destroy: async () => { destroyCalls += 1; } };
    const unlinkFailure = Object.assign(new Error('temporary storage failure'), { code: 'EACCES' });

    await assert.rejects(unlinkImageBeforeMetadataDelete(image, 'private/image.png', async () => { throw unlinkFailure; }), /temporary storage failure/);
    assert.equal(destroyCalls, 0, 'metadata must remain while the file could not be removed');

    await unlinkImageBeforeMetadataDelete(image, 'private/image.png', async () => {});
    assert.equal(destroyCalls, 1, 'a retry removes the file and then its metadata');
  });

  it('treats an already-missing image file as a completed unlink', async () => {
    let destroyCalls = 0;
    const image = { destroy: async () => { destroyCalls += 1; } };
    const missing = Object.assign(new Error('missing'), { code: 'ENOENT' });
    await unlinkImageBeforeMetadataDelete(image, 'private/missing.png', async () => { throw missing; });
    assert.equal(destroyCalls, 1);
  });
});
