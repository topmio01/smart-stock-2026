import type { Request, RequestHandler } from 'express';
import { HttpError } from '../middlewares/http-error.js';
import { phase5Service } from '../services/phase5.service.js';

function access(req: Request) {
  if (!req.auth) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required');
  return req.auth;
}
function part(req: Request, key: 'body' | 'query' | 'params'): Record<string, unknown> {
  const value = req.validated?.[key] ?? req[key];
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}
function endpoint(run: (req: Request) => Promise<{ status: number; body: unknown; headers?: Record<string, string> }>): RequestHandler {
  return (req, res, next) => {
    void run(req).then((result) => {
      for (const [name, value] of Object.entries(result.headers ?? {})) res.setHeader(name, value);
      if (result.status === 204) res.status(204).end();
      else if (typeof result.body === 'string') res.status(result.status).send(result.body);
      else res.status(result.status).json(result.body);
    }).catch(next);
  };
}

export const phase5Controller = {
  dashboardSummary: endpoint(async (req) => ({ status: 200, body: await phase5Service.dashboard(part(req, 'query'), access(req)) })),
  dashboardSeries: endpoint(async (req) => ({ status: 200, body: await phase5Service.dashboard(part(req, 'query'), access(req), true) })),
  report: (name: Parameters<typeof phase5Service.report>[0]): RequestHandler => endpoint((req) => phase5Service.report(name, part(req, 'query'), access(req))),
  notifications: endpoint((req) => phase5Service.notifications(part(req, 'query'), access(req))),
  markNotificationRead: endpoint((req) => phase5Service.markNotificationRead(String(part(req, 'params').id), access(req))),
  markAllNotificationsRead: endpoint((req) => phase5Service.markAllNotificationsRead(access(req))),
};
