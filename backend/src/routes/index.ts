import { Router } from 'express';
import { createAuthRouter } from './auth.routes';
import type { AuthService } from '../services/auth.service';
import type { createRateLimiters } from '../services/rate-limit.service';
import { createProductsRouter } from './products.routes';
import { createLocationItemRouter, createLocationRouter, createMasterDataRouter } from './master-data.routes';
import { createInventoryRouter, stockInRouter, stockOutRouter } from './inventory.routes';
import { createCountsRouter, createTransfersRouter } from './transfers-counts.routes.js';
import { createDashboardRouter, createNotificationsRouter, createReportsRouter } from './phase5.routes.js';
import { createUsersRouter } from './users.routes.js';
import { createAddressRouter } from './address.routes.js';
import { createOrdersRouter } from './orders.routes.js';
import { createStoreProductsRouter } from './store-products.routes.js';
import { createCustomerAuthRouter } from './customer-auth.routes.js';
import { CustomerAuthService } from '../services/customer-auth.service.js';
import { createCustomerRouter } from './customer.routes.js';
import { createPaymentAccountsRouter, createPublicPaymentAccountsRouter } from './payment-accounts.routes.js';

type RateLimiters = ReturnType<typeof createRateLimiters>;

export function createApiRouter(authService: AuthService, limiters: RateLimiters): Router {
  const router = Router();
  const customerAuthService = new CustomerAuthService();
  router.get('/health', (_req, res) => res.status(200).json({ data: { status: 'ok' } }));
  router.use('/address', createAddressRouter());
  router.use('/orders', createOrdersRouter(customerAuthService));
  router.use('/store/products', createStoreProductsRouter());
  router.use('/auth', createAuthRouter(authService, limiters));
  router.use('/customer/auth', createCustomerAuthRouter(limiters, customerAuthService));
  router.use('/customer', createCustomerRouter(customerAuthService));
  router.use('/products', createProductsRouter());
  router.use('/categories', createMasterDataRouter('categories'));
  router.use('/brands', createMasterDataRouter('brands'));
  router.use('/suppliers', createMasterDataRouter('suppliers'));
  router.use('/units', createMasterDataRouter('units'));
  router.use('/warehouses', createMasterDataRouter('warehouses'));
  router.use('/warehouses/:warehouseId/locations', createLocationRouter());
  router.use('/locations', createLocationItemRouter());
  router.use('/inventory', createInventoryRouter());
  router.use('/stock-in', stockInRouter);
  router.use('/stock-out', stockOutRouter);
  router.use('/stock-transfers', createTransfersRouter());
  router.use('/stock-counts', createCountsRouter());
  router.use('/dashboard', createDashboardRouter());
  router.use('/reports', createReportsRouter());
  router.use('/notifications', createNotificationsRouter());
  router.use('/users', createUsersRouter());
  router.use('/store/payment-accounts', createPublicPaymentAccountsRouter());
  router.use('/payment-accounts', createPaymentAccountsRouter());
  return router;
}

