import { Router } from 'express';
import { createAuthController } from '../controllers/auth.controller';
import { authenticate } from '../middlewares/authenticate';
import { requireCookieCsrf } from '../middlewares/require-cookie-csrf';
import { validateRequest } from '../middlewares/validate-request';
import type { AuthService } from '../services/auth.service';
import type { createRateLimiters } from '../services/rate-limit.service';
import { loginSchema, refreshSchema } from '../validators/auth.validators';

type RateLimiters = ReturnType<typeof createRateLimiters>;

export function createAuthRouter(authService: AuthService, limiters: Pick<RateLimiters, 'login' | 'refresh'>): Router {
  const router = Router();
  const controller = createAuthController(authService);

  router.post('/login', limiters.login, validateRequest(loginSchema), controller.login);
  router.post('/refresh', limiters.refresh, requireCookieCsrf, validateRequest(refreshSchema), controller.refresh);
  router.post('/logout', authenticate, requireCookieCsrf, validateRequest(refreshSchema), controller.logout);
  router.get('/me', authenticate, controller.me);
  return router;
}
