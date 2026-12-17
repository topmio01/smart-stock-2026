import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';

function keyBytes(value: string, name: string): Buffer {
  const key = Buffer.from(value, 'base64');
  if (key.length !== 32) throw new Error(`${name} must be exactly 32 bytes (base64 encoded)`);
  return key;
}

export function normalizeThaiPhone(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.startsWith('0066')) return `66${digits.slice(4)}`;
  if (digits.startsWith('66')) return digits;
  if (digits.startsWith('0')) return `66${digits.slice(1)}`;
  return digits;
}

export function encryptCustomerPhone(phone: string, encryptionKey: string): string {
  return encryptCustomerText(normalizeThaiPhone(phone), encryptionKey);
}

export function encryptCustomerText(value: string, encryptionKey: string): string {
  const key = keyBytes(encryptionKey, 'CUSTOMER_PHONE_ENCRYPTION_KEY');
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join('.');
}

export function decryptCustomerPhone(payload: string, encryptionKey: string): string {
  return decryptCustomerText(payload, encryptionKey);
}

export function decryptCustomerText(payload: string, encryptionKey: string): string {
  const key = keyBytes(encryptionKey, 'CUSTOMER_PHONE_ENCRYPTION_KEY');
  const [version, ivText, tagText, ciphertextText] = payload.split('.');
  if (version !== VERSION || !ivText || !tagText || !ciphertextText) throw new Error('Invalid encrypted customer phone');
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivText, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagText, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(ciphertextText, 'base64url')), decipher.final()]).toString('utf8');
}

export function getCustomerPhoneBlindIndex(phone: string, blindIndexKey: string): string {
  const key = keyBytes(blindIndexKey, 'CUSTOMER_PHONE_BLIND_INDEX_KEY');
  return createHmac('sha256', key).update(normalizeThaiPhone(phone), 'utf8').digest('hex');
}

export function getCustomerCryptoConfig() {
  const encryptionKey = process.env.CUSTOMER_PHONE_ENCRYPTION_KEY?.trim();
  const blindIndexKey = process.env.CUSTOMER_PHONE_BLIND_INDEX_KEY?.trim();
  if (!encryptionKey || !blindIndexKey) {
    throw new Error('CUSTOMER_PHONE_ENCRYPTION_KEY and CUSTOMER_PHONE_BLIND_INDEX_KEY must be configured');
  }
  keyBytes(encryptionKey, 'CUSTOMER_PHONE_ENCRYPTION_KEY');
  keyBytes(blindIndexKey, 'CUSTOMER_PHONE_BLIND_INDEX_KEY');
  return { encryptionKey, blindIndexKey };
}
