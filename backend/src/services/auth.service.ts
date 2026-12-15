import { randomBytes, randomUUID, createHash } from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { HttpError } from '../middlewares/http-error';
import { AuthRepository } from '../repositories/auth.repository';
import sequelize from '../config/database';
import { RefreshToken } from '../models';

const ACCESS_TOKEN_SECONDS = 10 * 60;
const REFRESH_TOKEN_DAYS = 14;
const dummyPasswordHash = bcrypt.hash(randomBytes(32).toString('hex'), 12);

type AuthIdentity = { userId: string; sessionId: string; sessionVersion?: number };
type AuthContext = NonNullable<Express.Request['auth']>;

export type PublicAuthUser = {
  id: string;
  displayName: string;
  email: string;
  status: string;
  roles: string[];
  permissions: string[];
  warehouseIds: string[];
};

export type AuthSession = {
  accessToken: string;
  expiresAt: string;
  user: PublicAuthUser;
  refreshToken: string;
  refreshExpiresAt: Date;
  csrfToken: string;
};

type PlainUser = {
  id: string | number | bigint;
  name: string;
  email: string;
  status: string;
  passwordHash?: string;
  roles?: Array<{
    id: string | number | bigint;
    code: string;
    permissions?: Array<{ code: string }>;
  }>;
  warehouses?: Array<{ id: string | number | bigint }>;
};

function accessSecret(): string {
  const secret = process.env.JWT_ACCESS_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error('JWT_ACCESS_SECRET must be configured with at least 32 bytes');
  }
  return secret;
}

function refreshExpiresAt(): Date {
  const days = Number(process.env.REFRESH_TOKEN_TTL_DAYS ?? REFRESH_TOKEN_DAYS);
  if (!Number.isInteger(days) || days < 1 || days > 90) {
    throw new Error('REFRESH_TOKEN_TTL_DAYS must be an integer from 1 to 90');
  }
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function publicUser(plain: PlainUser, permissions: string[], warehouseIds: string[]): PublicAuthUser {
  return {
    id: String(plain.id),
    displayName: plain.name,
    email: plain.email,
    status: plain.status,
    roles: (plain.roles ?? []).map((role) => role.code),
    permissions,
    warehouseIds,
  };
}

export class AuthService {
  constructor(private readonly repository = new AuthRepository()) {}

  private async authorizationFor(plain: PlainUser, sessionId: string): Promise<{ user: PublicAuthUser; context: AuthContext }> {
    const roles = plain.roles ?? [];
    const isSystemAdmin = roles.some((role) => role.code === 'SUPER_ADMIN');
    const permissionCodes = roles.flatMap((role) => (role.permissions ?? []).map((permission) => permission.code));
    const permissions = [...new Set(isSystemAdmin ? await this.repository.listAllPermissionCodes() : permissionCodes)];
    const warehouseIds = isSystemAdmin
      ? await this.repository.listActiveWarehouses()
      : [...new Set((plain.warehouses ?? []).map((warehouse) => String(warehouse.id)))];
    return {
      user: publicUser(plain, permissions, warehouseIds),
      context: {
        userId: String(plain.id),
        roleIds: roles.map((role) => String(role.id)),
        permissions,
        warehouseIds,
        isSystemAdmin,
        sessionId,
      },
    };
  }

  private async currentUser(userId: string, sessionId: string): Promise<{ user: PublicAuthUser; context: AuthContext } | null> {
    if (!await this.repository.hasLiveFamily(userId, sessionId)) return null;
    const user = await this.repository.findUserById(userId);
    if (!user) return null;
    const plain = user.get({ plain: true }) as unknown as PlainUser;
    if (plain.status !== 'ACTIVE') return null;
    return this.authorizationFor(plain, sessionId);
  }

  async resolveAccessContext(identity: AuthIdentity): Promise<AuthContext | null> {
    const principal = await this.currentUser(identity.userId, identity.sessionId);
    return principal?.context ?? null;
  }

  async getCurrentUser(identity: AuthIdentity): Promise<PublicAuthUser> {
    const principal = await this.currentUser(identity.userId, identity.sessionId);
    if (!principal) throw new HttpError(401, 'SESSION_INVALID', 'The user session is no longer valid');
    return principal.user;
  }

  private issueAccessToken(userId: string, sessionId: string): { accessToken: string; expiresAt: string } {
    const now = Date.now();
    const expiresAt = new Date(now + ACCESS_TOKEN_SECONDS * 1000);
    const accessToken = jwt.sign({ tokenUse: 'access' }, accessSecret(), {
      algorithm: 'HS256',
      issuer: 'smart-stock',
      subject: userId,
      jwtid: sessionId,
      expiresIn: ACCESS_TOKEN_SECONDS,
    });
    return { accessToken, expiresAt: expiresAt.toISOString() };
  }

  private createSession(userId: string, sessionId: string, user: PublicAuthUser): AuthSession {
    const access = this.issueAccessToken(userId, sessionId);
    const refreshToken = randomBytes(48).toString('base64url');
    const csrfToken = randomBytes(32).toString('base64url');
    const expires = refreshExpiresAt();
    return { ...access, user, refreshToken, refreshExpiresAt: expires, csrfToken };
  }

  async login(email: string, password: string, userAgent: string | undefined): Promise<AuthSession> {
    const user = await this.repository.findUserByEmail(email.trim().toLowerCase());
    const plain = user?.get({ plain: true }) as unknown as PlainUser | undefined;
    const passwordHash = plain?.passwordHash ?? await dummyPasswordHash;
    const passwordMatches = await bcrypt.compare(password, passwordHash);
    if (!user || !plain || plain.status !== 'ACTIVE' || !passwordMatches) {
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    }

    const userId = String(plain.id);
    const familyId = randomUUID();
    const session = await this.authorizationFor(plain, familyId);
    const result = this.createSession(userId, familyId, session.user);
    await sequelize.transaction(async (transaction) => {
      await user.update({ lastLoginAt: new Date() }, { transaction });
      await RefreshToken.create({
        userId,
        tokenHash: tokenHash(result.refreshToken),
        familyId,
        expiresAt: result.refreshExpiresAt,
        revokedAt: null,
        replacedByTokenId: null,
        userAgent: userAgent?.slice(0, 512) ?? null,
        ipAddress: null,
      }, { transaction });
    });
    return result;
  }

  async refresh(rawRefreshToken: string | undefined, userAgent: string | undefined): Promise<AuthSession> {
    if (!rawRefreshToken || rawRefreshToken.length < 32 || rawRefreshToken.length > 256) {
      throw new HttpError(401, 'INVALID_REFRESH_TOKEN', 'The refresh session is invalid or expired');
    }

    type Outcome =
      | { kind: 'rotated'; session: AuthSession }
      | { kind: 'reuse' }
      | { kind: 'invalid' };
    const outcome = await sequelize.transaction(async (transaction): Promise<Outcome> => {
      const oldToken = await this.repository.findRefreshTokenByHash(tokenHash(rawRefreshToken), transaction);
      if (!oldToken) return { kind: 'invalid' };

      const old = oldToken.get({ plain: true }) as unknown as {
        id: string | number | bigint;
        userId: string | number | bigint;
        familyId: string;
        expiresAt: Date;
        revokedAt: Date | null;
      };
      if (old.revokedAt) {
        await this.repository.revokeFamily(old.familyId, transaction);
        return { kind: 'reuse' };
      }
      if (new Date(old.expiresAt).getTime() <= Date.now()) {
        await this.repository.revokeFamily(old.familyId, transaction);
        return { kind: 'invalid' };
      }

      const user = await this.repository.findUserById(String(old.userId), transaction);
      if (!user) {
        await this.repository.revokeFamily(old.familyId, transaction);
        return { kind: 'invalid' };
      }
      const plain = user.get({ plain: true }) as unknown as PlainUser;
      if (plain.status !== 'ACTIVE') {
        await this.repository.revokeFamily(old.familyId, transaction);
        return { kind: 'invalid' };
      }

      const principal = await this.authorizationFor(plain, old.familyId);
      const nextSession = this.createSession(String(plain.id), old.familyId, principal.user);
      const nextToken = await RefreshToken.create({
        userId: String(plain.id),
        tokenHash: tokenHash(nextSession.refreshToken),
        familyId: old.familyId,
        expiresAt: nextSession.refreshExpiresAt,
        revokedAt: null,
        replacedByTokenId: null,
        userAgent: userAgent?.slice(0, 512) ?? null,
        ipAddress: null,
      }, { transaction });
      await oldToken.update({ revokedAt: new Date(), replacedByTokenId: String(nextToken.get('id')) }, { transaction });
      return { kind: 'rotated', session: nextSession };
    });

    if (outcome.kind === 'reuse') {
      throw new HttpError(401, 'REFRESH_REUSE_DETECTED', 'The refresh session was revoked; sign in again');
    }
    if (outcome.kind !== 'rotated') {
      throw new HttpError(401, 'INVALID_REFRESH_TOKEN', 'The refresh session is invalid or expired');
    }
    return outcome.session;
  }

  async logout(userId: string, sessionId: string): Promise<void> {
    await this.repository.revokeFamily(sessionId, undefined, userId);
  }
}

export function assertAuthConfiguration(): void {
  accessSecret();
  refreshExpiresAt();
}
