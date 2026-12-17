import type { RequestHandler } from 'express';
import { HttpError } from './http-error.js';
import { CustomerAuthService, customerAuthCookies } from '../services/customer-auth.service.js';

function readCookie(req: Parameters<RequestHandler>[0], name: string): string | undefined {
  for (const item of (req.get('cookie') ?? '').split(';')) {
    const separator = item.indexOf('=');
    if (separator < 0 || item.slice(0, separator).trim() !== name) continue;
    try { return decodeURIComponent(item.slice(separator + 1).trim()); } catch { return undefined; }
  }
  return undefined;
}

export function createCustomerAuthenticate(service: CustomerAuthService): RequestHandler {
  return async (req, _res, next) => {
    try {
      const token = req.get('x-customer-session') || readCookie(req, customerAuthCookies.session);
      const session = await service.resolveSession(token);
      if (!session) return next(new HttpError(401, 'CUSTOMER_UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบก่อนดำเนินการต่อ'));
      req.customer = { customerId: session.customerId, sessionToken: token! };
      return next();
    } catch (error) { return next(error); }
  };
}

export function readCustomerSessionCookie(req: Parameters<RequestHandler>[0]): string | undefined {
  return readCookie(req, customerAuthCookies.session);
}
