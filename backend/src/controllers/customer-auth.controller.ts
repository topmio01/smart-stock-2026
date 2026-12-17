import type { RequestHandler, Response } from 'express';
import { HttpError } from '../middlewares/http-error.js';
import { CustomerAuthService, customerAuthCookies, type CustomerSessionResult } from '../services/customer-auth.service.js';
import { readCustomerSessionCookie } from '../middlewares/customer-authenticate.js';

function cookieOptions(path: string, httpOnly: boolean) {
  return { httpOnly, secure: process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true', sameSite: 'lax' as const, path };
}

function writeCookies(res: Response, session: CustomerSessionResult) {
  res.cookie(customerAuthCookies.session, session.token, { ...cookieOptions('/api/v1', true), expires: session.expiresAt });
  res.cookie(customerAuthCookies.csrf, session.csrfToken, { ...cookieOptions('/', false), expires: session.expiresAt });
}

function clearCookies(res: Response) {
  res.clearCookie(customerAuthCookies.session, cookieOptions('/api/v1', true));
  res.clearCookie(customerAuthCookies.csrf, cookieOptions('/', false));
}

function sessionResponse(session: CustomerSessionResult) {
  return {
    customer: session.customer,
    expiresAt: session.expiresAt.toISOString(),
    ...(process.env.NODE_ENV !== 'production' ? { sessionToken: session.token } : {}),
  };
}

export function createCustomerAuthController(service: CustomerAuthService) {
  const register: RequestHandler = async (req, res, next) => {
    try {
      const session = await service.register(req.body.phone, req.body.pin, req.body.displayName);
      writeCookies(res, session);
      res.status(201).json({ data: sessionResponse(session) });
    } catch (error) { next(error); }
  };
  const login: RequestHandler = async (req, res, next) => {
    try {
      const session = await service.login(req.body.phone, req.body.pin, req.get('user-agent'), service.hashIp(req.ip));
      writeCookies(res, session);
      res.status(200).json({ data: sessionResponse(session) });
    } catch (error) { next(error); }
  };
  const logout: RequestHandler = async (req, res, next) => {
    try {
      const token = readCustomerSessionCookie(req);
      await service.logout(token);
      clearCookies(res);
      res.status(204).end();
    } catch (error) { next(error); }
  };
  const me: RequestHandler = async (req, res, next) => {
    try {
      if (!req.customer) throw new HttpError(401, 'CUSTOMER_UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบก่อน');
      res.status(200).json({ data: await service.getPublicCustomer(req.customer.customerId) });
    } catch (error) { next(error); }
  };
  return { register, login, logout, me };
}
