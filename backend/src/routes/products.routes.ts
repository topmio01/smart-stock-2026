import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate';
import { requirePermission } from '../middlewares/authorize';
import { validateRequest } from '../middlewares/validate-request';
import { productListSchema, productPatchSchema, productSchema } from '../validators/products.validators';
import { productsController } from '../controllers/products.controller';
import { productImagesController, receiveProductImage } from '../controllers/product-images.controller';
import { productVariantsController } from '../controllers/product-variants.controller';
import { productVariantBulkSchema, productVariantPatchSchema, productVariantSchema } from '../validators/product-variants.validators';

export function createProductsRouter(): Router {
  const router = Router();
  router.use(authenticate);
  router.get(['', '/'], requirePermission('products.read'), validateRequest(productListSchema, 'query'), productsController.list);
  router.post(['', '/'], requirePermission('products.create'), validateRequest(productSchema), productsController.create);
  router.post('/:id/images', requirePermission('products.update'), receiveProductImage, productImagesController.upload);
  router.get('/:id/images/:imageId/download', requirePermission('products.read'), productImagesController.download);
  // Static path first so 'order' is never matched as an :imageId.
  router.put('/:id/images/order', requirePermission('products.update'), productImagesController.reorder);
  router.post('/:id/images/:imageId/primary', requirePermission('products.update'), productImagesController.setPrimary);
  router.patch('/:id/images/:imageId', requirePermission('products.update'), productImagesController.updateColor);
  router.delete('/:id/images/:imageId', requirePermission('products.update'), productImagesController.remove);
  router.get('/:productId/variants', requirePermission('products.read'), productVariantsController.list);
  router.post('/:productId/variants', requirePermission('products.update'), validateRequest(productVariantSchema), productVariantsController.create);
  router.post('/:productId/variants/bulk', requirePermission('products.update'), validateRequest(productVariantBulkSchema), productVariantsController.bulkCreate);
  router.patch('/:productId/variants/:variantId', requirePermission('products.update'), validateRequest(productVariantPatchSchema), productVariantsController.update);
  router.get('/barcode/:barcode', requirePermission('products.read'), productsController.byBarcode);
  router.get('/:id/balances', requirePermission('products.read'), productsController.balances);
  router.get('/:id/movements', requirePermission('products.read'), productsController.movements);
  router.get('/:id/serials', requirePermission('products.read'), productsController.serials);
  router.get('/:id', requirePermission('products.read'), productsController.get);
  router.put('/:id', requirePermission('products.update'), validateRequest(productPatchSchema), productsController.update);
  router.patch('/:id', requirePermission('products.update'), validateRequest(productPatchSchema), productsController.update);
  router.delete('/:id', requirePermission('products.deactivate'), productsController.remove);
  return router;
}
