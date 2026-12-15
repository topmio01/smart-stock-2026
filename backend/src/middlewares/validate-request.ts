import type { RequestHandler } from 'express';
import type { ZodType } from 'zod';

type RequestParts = 'body' | 'query' | 'params';

export function validateRequest(schema: ZodType, part: RequestParts = 'body'): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req[part]);
    if (!parsed.success) return next(parsed.error);
    req.validated ??= {};
    req.validated[part] = parsed.data;
    // Express 5 exposes req.query through a getter; retain normalized query data separately.
    if (part !== 'query') (req as unknown as Record<RequestParts, unknown>)[part] = parsed.data;
    return next();
  };
}

