import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
declare global {
  // Express exposes request augmentation through this namespace.
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId: string;
      validated?: Partial<Record<'body' | 'query' | 'params', unknown>>;
      auth?: {
        userId: string;
        roleIds: string[];
        permissions: string[];
        warehouseIds: string[];
        isSystemAdmin: boolean;
        sessionId: string;
      };
      customer?: {
        customerId: string;
        sessionToken: string;
      };
    }
  }
}

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const suppliedId = req.header('x-request-id');
  const requestId = suppliedId && /^[\w-]{1,100}$/.test(suppliedId) ? suppliedId : randomUUID();
  req.requestId = requestId;
  res.setHeader('x-request-id', requestId);
  next();
}

