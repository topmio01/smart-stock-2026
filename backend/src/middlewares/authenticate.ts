import type { RequestHandler } from 'express';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import { HttpError } from './http-error';

type AccessClaims = JwtPayload & {
  sub: string;
  sessionVersion?: number;
  tokenUse?: 'access';
};

function requiredSecret(): string {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error('JWT_ACCESS_SECRET must be configured with at least 32 bytes');
  }
  return secret;
}

export const authenticate: RequestHandler = (req, _res, next) => {
  const [scheme, token, extra] = (req.header('authorization') ?? '').split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token || extra) {
    return next(new HttpError(401, 'UNAUTHENTICATED', 'Authentication is required'));
  }

  let secret: string;
  try {
    secret = requiredSecret();
  } catch (error) {
    return next(error);
  }

  let claims: AccessClaims;
  try {
    claims = jwt.verify(token, secret, { algorithms: ['HS256'], issuer: 'smart-stock' }) as AccessClaims;
  } catch {
    return next(new HttpError(401, 'INVALID_TOKEN', 'The access token is invalid or expired'));
  }

  if (!claims.sub || !claims.jti || claims.tokenUse !== 'access') {
    return next(new HttpError(401, 'INVALID_TOKEN', 'The access token is invalid or expired'));
  }
  const resolver = req.app.locals.resolveAccessContext as ((identity: {
    userId: string;
    sessionId: string;
    sessionVersion?: number;
  }) => Promise<NonNullable<Express.Request['auth']> | null>) | undefined;
  if (!resolver) {
    return next(new HttpError(503, 'AUTHORIZATION_UNAVAILABLE', 'Authorization service is not configured'));
  }
  void Promise.resolve().then(() => resolver({
    userId: claims.sub,
    sessionId: typeof claims.jti === 'string' ? claims.jti : '',
    sessionVersion: typeof claims.sessionVersion === 'number' ? claims.sessionVersion : undefined,
  })).then((context) => {
    if (!context) return next(new HttpError(401, 'SESSION_INVALID', 'The user session is no longer valid'));
    req.auth = context;
    return next();
  }).catch(next);
};

