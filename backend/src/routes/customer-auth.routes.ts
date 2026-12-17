import { Router } from 'express';
import { createCustomerAuthController } from '../controllers/customer-auth.controller.js';
import { createCustomerAuthenticate } from '../middlewares/customer-authenticate.js';
import { validateRequest } from '../middlewares/validate-request.js';
import { CustomerAuthService } from '../services/customer-auth.service.js';
import type { createRateLimiters } from '../services/rate-limit.service.js';
import { customerLoginSchema, customerRegisterSchema } from '../validators/customer-auth.validators.js';

type RateLimiters = ReturnType<typeof createRateLimiters>;

export function createCustomerAuthRouter(limiters: Pick<RateLimiters, 'login'>, service = new CustomerAuthService()): Router {
  const router = Router();
  const controller = createCustomerAuthController(service);
  router.post('/register', validateRequest(customerRegisterSchema), controller.register);
  router.post('/login', limiters.login, validateRequest(customerLoginSchema), controller.login);
  // Logout only revokes the current session; it does not mutate customer data.
  // Keeping it CSRF-independent also makes logout reliable through the Vite/Nginx proxy.
  router.post('/logout', createCustomerAuthenticate(service), controller.logout);
  router.get('/me', createCustomerAuthenticate(service), controller.me);
  return router;
}
