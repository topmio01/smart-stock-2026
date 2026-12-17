import { createHash, createHmac, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import { Op } from 'sequelize';
import { HttpError } from '../middlewares/http-error.js';
import sequelize from '../config/database.js';
import { Customer, CustomerLoginAttempt, CustomerSession } from '../models/index.js';
import { decryptCustomerPhone, decryptCustomerText, encryptCustomerPhone, encryptCustomerText, getCustomerCryptoConfig, getCustomerPhoneBlindIndex, normalizeThaiPhone } from './customer-crypto.service.js';

const SESSION_DAYS = 14;
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;
const CUSTOMER_SESSION_COOKIE = 'customerSession';
const CUSTOMER_CSRF_COOKIE = 'customerCsrf';

function pinPepper(): Buffer {
  const pepper = process.env.CUSTOMER_PIN_PEPPER?.trim();
  if (!pepper || Buffer.byteLength(pepper) < 32) throw new Error('CUSTOMER_PIN_PEPPER must be configured with at least 32 bytes');
  return Buffer.from(pepper, 'utf8');
}

const hashOptions = () => ({ type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1, hashLength: 32, secret: pinPepper() });
const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');

export function isWeakCustomerPin(pin: string): boolean {
  if (/^(\d)\1{5}$/.test(pin)) return true;
  if (pin === '123456' || pin === '654321') return true;
  return /^012345|123456|234567|345678|456789$/.test(pin);
}

export type CustomerPublic = { id: string; phoneMasked: string; displayName: string | null; forcePinChange: boolean };
export type CustomerSessionResult = { token: string; csrfToken: string; expiresAt: Date; customer: CustomerPublic };

function maskPhone(phone: string): string {
  const normalized = normalizeThaiPhone(phone);
  return normalized.length < 7 ? '***' : `${normalized.slice(0, 4)}***${normalized.slice(-3)}`;
}

function publicCustomer(row: Record<string, unknown>, phone: string, encryptionKey: string): CustomerPublic {
  const ciphertext = row.displayNameCiphertext as string | null;
  let displayName: string | null = null;
  if (ciphertext?.startsWith('v1.')) {
    try { displayName = decryptCustomerText(ciphertext, encryptionKey); } catch { displayName = null; }
  }
  return { id: String(row.id), phoneMasked: maskPhone(phone), displayName, forcePinChange: Boolean(row.forcePinChange) };
}

async function verifyPin(pin: string, hash: string): Promise<boolean> {
  return argon2.verify(hash, pin, { secret: pinPepper() });
}

function genericLoginError(): HttpError {
  return new HttpError(401, 'INVALID_CUSTOMER_CREDENTIALS', 'เบอร์โทรศัพท์หรือ PIN ไม่ถูกต้อง');
}

export class CustomerAuthService {
  hashIp(ip: string | undefined): string | undefined {
    if (!ip) return undefined;
    const { blindIndexKey } = getCustomerCryptoConfig();
    return createHmac('sha256', blindIndexKey).update(ip).digest('hex');
  }
  async register(phone: string, pin: string, displayName?: string): Promise<CustomerSessionResult> {
    if (isWeakCustomerPin(pin)) throw new HttpError(400, 'WEAK_PIN', 'กรุณาตั้ง PIN ที่คาดเดาได้ยากขึ้น');
    const normalized = normalizeThaiPhone(phone);
    const { encryptionKey, blindIndexKey } = getCustomerCryptoConfig();
    const blindIndex = getCustomerPhoneBlindIndex(normalized, blindIndexKey);
    const pinHash = await argon2.hash(pin, hashOptions());
    try {
      return await sequelize.transaction(async (transaction) => {
        const existing = await Customer.findOne({ where: { phoneBlindIndex: blindIndex }, transaction });
        if (existing) throw new HttpError(409, 'CUSTOMER_EXISTS', 'เบอร์โทรศัพท์นี้สมัครสมาชิกแล้ว');
        const customer = await Customer.create({
          phoneCiphertext: encryptCustomerPhone(normalized, encryptionKey), phoneBlindIndex: blindIndex, pinHash,
          displayNameCiphertext: displayName?.trim() ? encryptCustomerText(displayName.trim(), encryptionKey) : null, privacyConsentAt: new Date(), status: 'ACTIVE',
        }, { transaction });
        return this.createSession(customer, normalized, transaction);
      });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw error;
    }
  }

  async login(phone: string, pin: string, userAgent?: string, ipHash?: string): Promise<CustomerSessionResult> {
    const normalized = normalizeThaiPhone(phone);
    const { blindIndexKey } = getCustomerCryptoConfig();
    const blindIndex = getCustomerPhoneBlindIndex(normalized, blindIndexKey);
    const customer = await Customer.findOne({ where: { phoneBlindIndex: blindIndex } });
    const row = customer?.get({ plain: true }) as Record<string, unknown> | undefined;
    const lockedUntil = row?.lockedUntil ? new Date(row.lockedUntil as string | Date) : null;
    const isLocked = row?.status === 'LOCKED' && lockedUntil && lockedUntil.getTime() > Date.now();
    let valid = false;
    if (row?.pinHash) valid = await verifyPin(pin, String(row.pinHash));
    else await argon2.hash(pin, hashOptions());
    const lockExpired = row?.status === 'LOCKED' && lockedUntil && lockedUntil.getTime() <= Date.now();
    if (!customer || !row || isLocked || (!lockExpired && row.status !== 'ACTIVE') || !valid) {
      if (customer && row && !isLocked && !valid) await this.recordFailure(customer, blindIndex, ipHash);
      throw genericLoginError();
    }
    return sequelize.transaction(async (transaction) => {
      await CustomerLoginAttempt.create({ customerId: customer.get('id'), phoneBlindIndex: blindIndex, ipHash: ipHash ?? null, outcome: 'SUCCESS', createdAt: new Date() }, { transaction });
      await customer.update({ status: 'ACTIVE', failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() }, { transaction });
      return this.createSession(customer, normalized, transaction, userAgent, ipHash);
    });
  }

  private async recordFailure(customer: import('sequelize').Model, blindIndex: string, ipHash?: string) {
    await sequelize.transaction(async (transaction) => {
      const count = Number(customer.get('failedLoginCount') ?? 0) + 1;
      await CustomerLoginAttempt.create({ customerId: customer.get('id'), phoneBlindIndex: blindIndex, ipHash: ipHash ?? null, outcome: count >= MAX_FAILED_ATTEMPTS ? 'LOCKED' : 'INVALID', createdAt: new Date() }, { transaction });
      await customer.update({ failedLoginCount: count, ...(count >= MAX_FAILED_ATTEMPTS ? { status: 'LOCKED', lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000) } : {}) }, { transaction });
    });
  }

  private async createSession(customer: import('sequelize').Model, phone: string, transaction: import('sequelize').Transaction, userAgent?: string, ipHash?: string): Promise<CustomerSessionResult> {
    const token = randomBytes(48).toString('base64url');
    const csrfToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
    await CustomerSession.create({ customerId: customer.get('id'), tokenHash: tokenHash(token), expiresAt, revokedAt: null, userAgent: userAgent?.slice(0, 512) ?? null, ipHash: ipHash ?? null }, { transaction });
    const row = customer.get({ plain: true }) as Record<string, unknown>;
    const { encryptionKey } = getCustomerCryptoConfig();
    return { token, csrfToken, expiresAt, customer: publicCustomer(row, phone, encryptionKey) };
  }

  async resolveSession(token: string | undefined): Promise<{ customerId: string } | null> {
    if (!token || token.length < 32) return null;
    const session = await CustomerSession.findOne({ where: { tokenHash: tokenHash(token), revokedAt: null, expiresAt: { [Op.gt]: new Date() } } });
    if (!session) return null;
    const customer = await Customer.findByPk(String(session.get('customerId')));
    if (!customer || customer.get('status') !== 'ACTIVE') return null;
    return { customerId: String(session.get('customerId')) };
  }

  async getNormalizedPhone(customerId: string): Promise<string> {
    const customer = await Customer.findByPk(customerId);
    if (!customer) throw new HttpError(401, 'CUSTOMER_UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบก่อนดำเนินการต่อ');
    const { encryptionKey } = getCustomerCryptoConfig();
    return decryptCustomerPhone(String(customer.get('phoneCiphertext')), encryptionKey);
  }

  async getPublicCustomer(customerId: string): Promise<CustomerPublic> {
    const customer = await Customer.findByPk(customerId);
    if (!customer || customer.get('status') !== 'ACTIVE') throw new HttpError(401, 'CUSTOMER_UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบก่อนดำเนินการต่อ');
    const { encryptionKey } = getCustomerCryptoConfig();
    const row = customer.get({ plain: true }) as Record<string, unknown>;
    return publicCustomer(row, decryptCustomerPhone(String(row.phoneCiphertext), encryptionKey), encryptionKey);
  }

  async logout(token: string | undefined): Promise<void> {
    if (token) await CustomerSession.update({ revokedAt: new Date() }, { where: { tokenHash: tokenHash(token), revokedAt: null } });
  }
}

export const customerAuthCookies = { session: CUSTOMER_SESSION_COOKIE, csrf: CUSTOMER_CSRF_COOKIE };
