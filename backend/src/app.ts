import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { createApiRouter } from './routes';
import { errorHandler } from './middlewares/error-handler';
import { notFoundHandler } from './middlewares/not-found';
import { requestContext } from './middlewares/request-context';
import { openApiDocument } from './services/openapi.service';
import { configuredOrigins } from './services/origins.service';
import type { AuthService } from './services/auth.service';
import type { createRateLimiters } from './services/rate-limit.service';

type RateLimiters = ReturnType<typeof createRateLimiters>;

export type AppDependencies = {
  authService: AuthService;
  rateLimiters: RateLimiters;
  readinessCheck: () => Promise<void>;
};

export function createApp(dependencies: AppDependencies): Express {
  const app = express();
  const origins = configuredOrigins();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(requestContext);
  app.use(helmet());
  app.use(cors({
    credentials: true,
    origin(origin, callback) {
      if (origin && origins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
  }));
  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.locals.readinessCheck = dependencies.readinessCheck;
  app.locals.resolveAccessContext = dependencies.authService.resolveAccessContext.bind(dependencies.authService);

  app.get('/health/live', (_req, res) => res.status(200).json({ data: { status: 'ok' } }));
  app.get('/health/ready', async (req, res) => {
    try {
      await dependencies.readinessCheck();
      res.status(200).json({ data: { status: 'ready' } });
    } catch (error) {
      res.status(503).json({ data: { status: 'not_ready' } });
      console.error('Readiness check failed', { requestId: req.requestId, error });
    }
  });

  app.use('/api-docs', helmet({ contentSecurityPolicy: false }), swaggerUi.serve, swaggerUi.setup(openApiDocument));
  app.use('/api/v1', dependencies.rateLimiters.api, createApiRouter(dependencies.authService, dependencies.rateLimiters));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

