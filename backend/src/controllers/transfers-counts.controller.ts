import type { Request, RequestHandler } from 'express';
import { HttpError } from '../middlewares/http-error.js';
import { transfersCountsService } from '../services/transfers-counts.service.js';

function access(req: Request) {
  if (!req.auth) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required');
  return req.auth;
}

function part(req: Request, key: 'body' | 'query'): Record<string, unknown> {
  const value = req.validated?.[key] ?? req[key];
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

function endpoint(run: (req: Request) => Promise<{ status: number; body: unknown }>): RequestHandler {
  return (req, res, next) => {
    void run(req).then((result) => res.status(result.status).json(result.body)).catch(next);
  };
}

export const transfersController = {
  list: endpoint((req) => transfersCountsService.transferList(part(req, 'query'), access(req))),
  get: endpoint((req) => transfersCountsService.getTransfer(String(req.params.id), access(req))),
  create: endpoint((req) => transfersCountsService.createTransfer(part(req, 'body'), access(req), req.get('Idempotency-Key'), req.requestId)),
  patch: endpoint((req) => transfersCountsService.patchTransfer(String(req.params.id), part(req, 'body'), access(req), req.requestId)),
  command(action: 'submit' | 'approve' | 'reject' | 'dispatch' | 'receive' | 'cancel'): RequestHandler {
    return endpoint((req) => transfersCountsService.transferCommand(String(req.params.id), action, part(req, 'body'), access(req), req.get('Idempotency-Key'), req.requestId));
  },
};

export const countsController = {
  list: endpoint((req) => transfersCountsService.countList(part(req, 'query'), access(req))),
  get: endpoint((req) => transfersCountsService.getCount(String(req.params.id), access(req))),
  create: endpoint((req) => transfersCountsService.createCount(part(req, 'body'), access(req), req.get('Idempotency-Key'), req.requestId)),
  patch: endpoint((req) => transfersCountsService.patchCount(String(req.params.id), part(req, 'body'), access(req), req.requestId)),
  command(action: 'submit' | 'approve' | 'reject' | 'cancel'): RequestHandler {
    return endpoint((req) => transfersCountsService.countCommand(String(req.params.id), action, part(req, 'body'), access(req), req.get('Idempotency-Key'), req.requestId));
  },
};
