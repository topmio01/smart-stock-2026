import type { Request, RequestHandler } from 'express';
import { HttpError } from '../middlewares/http-error.js';
import { inventoryService } from '../services/inventory.service.js';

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
    void run(req).then((result) => {
      if (result.status === 204) res.status(204).end();
      else res.status(result.status).json(result.body);
    }).catch(next);
  };
}

function documentController(kind: 'stock-in' | 'stock-out') {
  return {
    list: endpoint((req) => inventoryService.listDocuments(kind, part(req, 'query'), access(req))),
    get: endpoint((req) => inventoryService.getDocument(kind, String(req.params.id), access(req))),
    create: endpoint((req) => inventoryService.createDocument(kind, part(req, 'body'), access(req), req.get('Idempotency-Key'), req.requestId)),
    patch: endpoint((req) => inventoryService.patchDocument(kind, String(req.params.id), part(req, 'body'), access(req), req.requestId)),
    command(action: 'submit' | 'approve' | 'reject' | 'cancel'): RequestHandler {
      return endpoint((req) => inventoryService.command(kind, String(req.params.id), action, part(req, 'body'), access(req), req.get('Idempotency-Key'), req.requestId));
    },
  };
}

export const stockInController = documentController('stock-in');
export const stockOutController = documentController('stock-out');

export const inventoryController = {
  balances: endpoint((req) => inventoryService.readBalances(part(req, 'query'), access(req))),
  lowStock: endpoint((req) => inventoryService.readBalances({ ...part(req, 'query'), lowStock: 'true' }, access(req))),
  movements: endpoint((req) => inventoryService.readMovements(part(req, 'query'), access(req))),
  reconciliation: endpoint((req) => inventoryService.readReconciliation(part(req, 'query'), access(req))),
};

