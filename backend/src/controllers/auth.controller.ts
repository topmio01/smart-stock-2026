import type { Request, RequestHandler, Response } from 'express';
import { REFRESH_TOKEN_COOKIE } from '../auth/constants';
import type { AuthService, AuthSession } from '../services/auth.service';
import { HttpError } from '../middlewares/http-error';

const CSRF_COOKIE = 'csrfToken';
const AUTH_COOKIE_PATH = '/api/v1/auth';
const CSRF_COOKIE_PATH = '/';

function cookieOptions(): { httpOnly: true; secure: boolean; sameSite: 'strict'; path: string } {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true',
    sameSite: 'strict',
    path: AUTH_COOKIE_PATH,
  };
}

function readCookie(req: Request, name: string): string | undefined {
  for (const item of (req.get('cookie') ?? '').split(';')) {
    const separator = item.indexOf('=');
    if (separator < 0 || item.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(item.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function writeSessionCookies(res: Response, session: AuthSession): void {
  const options = cookieOptions();
  res.cookie(REFRESH_TOKEN_COOKIE, session.refreshToken, { ...options, expires: session.refreshExpiresAt });
  res.cookie(CSRF_COOKIE, session.csrfToken, {
    ...options,
    httpOnly: false,
    path: CSRF_COOKIE_PATH,
    expires: session.refreshExpiresAt,
  });
}

function clearSessionCookies(res: Response): void {
  const options = cookieOptions();
  res.clearCookie(REFRESH_TOKEN_COOKIE, options);
  res.clearCookie(CSRF_COOKIE, { ...options, httpOnly: false, path: CSRF_COOKIE_PATH });
}

function sessionData(session: AuthSession) {
  return { accessToken: session.accessToken, expiresAt: session.expiresAt, user: session.user };
}

export function createAuthController(authService: AuthService): {
  login: RequestHandler;
  refresh: RequestHandler;
  logout: RequestHandler;
  me: RequestHandler;
} {
  return {
    login: async (req, res, next) => {
      try {
        const { email, password } = req.body as { email: string; password: string };
        const session = await authService.login(email, password, req.get('user-agent'));
        writeSessionCookies(res, session);
        res.status(200).json({ data: sessionData(session) });
      } catch (error) {
        next(error);
      }
    },
    refresh: async (req, res, next) => {
      try {
        const session = await authService.refresh(readCookie(req, REFRESH_TOKEN_COOKIE), req.get('user-agent'));
        writeSessionCookies(res, session);
        res.status(200).json({ data: sessionData(session) });
      } catch (error) {
        next(error);
      }
    },
    logout: async (req, res, next) => {
      try {
        if (!req.auth) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required');
        await authService.logout(req.auth.userId, req.auth.sessionId);
        clearSessionCookies(res);
        res.status(204).end();
      } catch (error) {
        next(error);
      }
    },
    me: async (req, res, next) => {
      try {
        if (!req.auth) throw new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required');
        const user = await authService.getCurrentUser({ userId: req.auth.userId, sessionId: req.auth.sessionId });
        res.status(200).json({ data: user });
      } catch (error) {
        next(error);
      }
    },
  };
}

