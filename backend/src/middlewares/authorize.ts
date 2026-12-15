import type { RequestHandler } from 'express';
import { HttpError } from './http-error';

export function requirePermission(...required: string[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) return next(new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required'));
    if (!req.auth.isSystemAdmin && !required.every((permission) => req.auth?.permissions.includes(permission))) {
      return next(new HttpError(403, 'PERMISSION_DENIED', 'You do not have permission to perform this action'));
    }
    return next();
  };
}

export function requireWarehouseAccess(resolveId: (req: Express.Request) => string | undefined): RequestHandler {
  return requireWarehouseAccessAll((req) => {
    const id = resolveId(req);
    return id ? [id] : [];
  });
}

export function requireWarehouseAccessAll(resolveIds: (req: Express.Request) => string[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) return next(new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required'));
    const warehouseIds = [...new Set(resolveIds(req).filter(Boolean))];
    if (!warehouseIds.length) return next(new HttpError(400, 'WAREHOUSE_REQUIRED', 'A warehouse is required'));
    if (!req.auth.isSystemAdmin && warehouseIds.some((id) => !req.auth?.warehouseIds.includes(id))) {
      return next(new HttpError(403, 'WAREHOUSE_ACCESS_DENIED', 'You do not have access to this warehouse'));
    }
    return next();
  };
}

