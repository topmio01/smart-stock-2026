import { timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import { HttpError } from './http-error';
import { configuredOrigins } from '../services/origins.service';

function cookieValue(cookieHeader: string | undefined, name: string): string | undefined {
  for (const part of (cookieHeader ?? '').split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export const requireCookieCsrf: RequestHandler = (req, _res, next) => {
  const origin = req.get('origin');
  if (!origin || !configuredOrigins().includes(origin)) {
    return next(new HttpError(403, 'ORIGIN_FORBIDDEN', 'Request origin is not allowed'));
  }

  const cookieHeader = req.get('cookie');
  const cookieTokens = [cookieValue(cookieHeader, 'csrfToken'), cookieValue(cookieHeader, 'customerCsrf')].filter((value): value is string => Boolean(value));
  const headerToken = req.get('x-csrf-token');
  if (!cookieTokens.length || !headerToken) {
    return next(new HttpError(403, 'CSRF_TOKEN_REQUIRED', 'A CSRF token is required'));
  }

  const headerBytes = Buffer.from(headerToken);
  const valid = cookieTokens.some((token) => {
    const cookieBytes = Buffer.from(token);
    return cookieBytes.length >= 32 && cookieBytes.length === headerBytes.length && timingSafeEqual(cookieBytes, headerBytes);
  });
  if (!valid) {
    return next(new HttpError(403, 'CSRF_TOKEN_INVALID', 'The CSRF token is invalid'));
  }
  return next();
};

