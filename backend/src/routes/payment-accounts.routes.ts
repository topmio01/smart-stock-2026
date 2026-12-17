import { Router } from 'express';
import { QueryTypes } from 'sequelize';
import type { Transaction } from 'sequelize';
import { sequelize } from '../config/database.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission } from '../middlewares/authorize.js';
import { HttpError } from '../middlewares/http-error.js';

type AccountType = 'BANK' | 'PROMPTPAY';
const columns = `id, account_type AS accountType, bank_code AS bankCode, bank_name AS bankName, account_name AS accountName,
  account_number AS accountNumber, branch, note, is_active AS isActive, is_default AS isDefault, sort_order AS sortOrder,
  created_at AS createdAt, updated_at AS updatedAt`;

const toDto = (row: Record<string, unknown>) => ({ ...row, isActive: Boolean(row.isActive), isDefault: Boolean(row.isDefault), sortOrder: Number(row.sortOrder ?? 0) });
const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

// Validates and normalises the body. Bank numbers keep digits only; PromptPay accepts a
// 10-digit phone or 13-digit national/tax ID.
function parseBody(body: Record<string, unknown>, partial = false) {
  const out: Record<string, unknown> = {};
  const has = (key: string) => body[key] !== undefined;
  if (!partial || has('accountType')) {
    const type = String(body.accountType ?? 'BANK') as AccountType;
    if (type !== 'BANK' && type !== 'PROMPTPAY') throw new HttpError(422, 'VALIDATION_ERROR', 'ประเภทบัญชีไม่ถูกต้อง');
    out.account_type = type;
  }
  if (!partial || has('bankName')) { const v = text(body.bankName, 120); if (!v) throw new HttpError(422, 'VALIDATION_ERROR', 'กรุณาระบุชื่อธนาคาร'); out.bank_name = v; }
  if (!partial || has('accountName')) { const v = text(body.accountName, 160); if (!v) throw new HttpError(422, 'VALIDATION_ERROR', 'กรุณาระบุชื่อบัญชี'); out.account_name = v; }
  if (!partial || has('accountNumber')) {
    const digits = String(body.accountNumber ?? '').replace(/\D/g, '');
    const type = (out.account_type as AccountType | undefined) ?? (body.accountType as AccountType | undefined);
    const ok = type === 'PROMPTPAY' ? digits.length === 10 || digits.length === 13 : digits.length >= 10 && digits.length <= 15;
    if (!ok) throw new HttpError(422, 'VALIDATION_ERROR', type === 'PROMPTPAY' ? 'พร้อมเพย์ต้องเป็นเบอร์ 10 หลัก หรือเลขประจำตัว 13 หลัก' : 'เลขบัญชีต้องเป็นตัวเลข 10–15 หลัก');
    out.account_number = digits;
  }
  if (has('bankCode') || !partial) out.bank_code = text(body.bankCode, 20) || null;
  if (has('branch') || !partial) out.branch = text(body.branch, 120) || null;
  if (has('note') || !partial) out.note = text(body.note, 255) || null;
  if (has('isActive') || !partial) out.is_active = body.isActive === undefined ? true : Boolean(body.isActive);
  if (has('isDefault') || !partial) out.is_default = Boolean(body.isDefault);
  if (has('sortOrder')) { const n = Number(body.sortOrder); if (!Number.isInteger(n) || n < 0 || n > 9999) throw new HttpError(422, 'VALIDATION_ERROR', 'ลำดับไม่ถูกต้อง'); out.sort_order = n; }
  return out;
}

async function ensureSingleDefault(transaction: Transaction, keepId: number) {
  await sequelize.query('UPDATE payment_accounts SET is_default = FALSE WHERE id <> ? AND is_default = TRUE', { replacements: [keepId], transaction });
}

// An inactive account cannot stay default; promote the first active one so customers always see one.
async function repairDefault(transaction: Transaction) {
  await sequelize.query('UPDATE payment_accounts SET is_default = FALSE WHERE is_active = FALSE AND is_default = TRUE', { transaction });
  const rows = await sequelize.query<{ n: number }>('SELECT COUNT(*) AS n FROM payment_accounts WHERE is_default = TRUE', { transaction, type: QueryTypes.SELECT });
  if (Number(rows[0]?.n ?? 0) === 0) {
    await sequelize.query('UPDATE payment_accounts SET is_default = TRUE WHERE is_active = TRUE ORDER BY sort_order, id LIMIT 1', { transaction });
  }
}

function duplicateGuard(error: unknown): never {
  if ((error as { name?: string })?.name === 'SequelizeUniqueConstraintError' || (error as { original?: { code?: string } })?.original?.code === 'ER_DUP_ENTRY') {
    throw new HttpError(409, 'DUPLICATE_ACCOUNT', 'มีเลขบัญชีนี้อยู่แล้ว');
  }
  throw error;
}

/** Public: active accounts for the storefront payment screens (no audit fields). */
export function createPublicPaymentAccountsRouter(): Router {
  const router = Router();
  router.get('/', async (_req, res, next) => {
    try {
      const rows = await sequelize.query<Record<string, unknown>>(
        'SELECT id, account_type AS accountType, bank_code AS bankCode, bank_name AS bankName, account_name AS accountName, account_number AS accountNumber, branch, note, is_default AS isDefault FROM payment_accounts WHERE is_active = TRUE ORDER BY is_default DESC, sort_order, id',
        { type: QueryTypes.SELECT },
      );
      res.setHeader('Cache-Control', 'no-store');
      res.json({ data: rows.map((row) => ({ ...row, isDefault: Boolean(row.isDefault) })) });
    } catch (error) { next(error); }
  });
  return router;
}

/** Admin CRUD. */
export function createPaymentAccountsRouter(): Router {
  const router = Router();
  router.use(authenticate);

  router.get('/', requirePermission('payment-accounts.read'), async (_req, res, next) => {
    try {
      const rows = await sequelize.query<Record<string, unknown>>(`SELECT ${columns} FROM payment_accounts ORDER BY sort_order, id`, { type: QueryTypes.SELECT });
      res.json({ data: rows.map(toDto) });
    } catch (error) { next(error); }
  });

  router.post('/', requirePermission('payment-accounts.manage'), async (req, res, next) => {
    try {
      const data = parseBody(req.body as Record<string, unknown>);
      const actor = req.auth?.userId ?? null;
      const id = await sequelize.transaction(async (transaction) => {
        const maxRows = await sequelize.query<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM payment_accounts', { transaction, type: QueryTypes.SELECT });
        const sortOrder = data.sort_order ?? Number(maxRows[0]?.m ?? -1) + 1;
        try {
          await sequelize.query(
            `INSERT INTO payment_accounts (account_type, bank_code, bank_name, account_name, account_number, branch, note, is_active, is_default, sort_order, created_by, updated_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
            { replacements: [data.account_type, data.bank_code, data.bank_name, data.account_name, data.account_number, data.branch, data.note, data.is_active, data.is_default && data.is_active, sortOrder, actor, actor], transaction },
          );
        } catch (error) { duplicateGuard(error); }
        const rows = await sequelize.query<{ id: number }>('SELECT id FROM payment_accounts WHERE account_type = ? AND account_number = ? LIMIT 1', { replacements: [data.account_type, data.account_number], transaction, type: QueryTypes.SELECT });
        const newId = Number(rows[0]?.id);
        if (data.is_default && data.is_active) await ensureSingleDefault(transaction, newId);
        await repairDefault(transaction);
        return newId;
      });
      const rows = await sequelize.query<Record<string, unknown>>(`SELECT ${columns} FROM payment_accounts WHERE id = ?`, { replacements: [id], type: QueryTypes.SELECT });
      res.status(201).json({ data: toDto(rows[0]!) });
    } catch (error) { next(error); }
  });

  router.patch('/:id', requirePermission('payment-accounts.manage'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) throw new HttpError(404, 'ACCOUNT_NOT_FOUND', 'ไม่พบบัญชีนี้');
      const body = req.body as Record<string, unknown>;
      await sequelize.transaction(async (transaction) => {
        const current = await sequelize.query<{ accountType: AccountType }>('SELECT account_type AS accountType FROM payment_accounts WHERE id = ? FOR UPDATE', { replacements: [id], transaction, type: QueryTypes.SELECT });
        if (!current.length) throw new HttpError(404, 'ACCOUNT_NOT_FOUND', 'ไม่พบบัญชีนี้');
        // Account-number validation depends on the type, so fall back to the stored type.
        const data = parseBody({ accountType: current[0]!.accountType, ...body }, true);
        if (body.accountType === undefined) delete data.account_type;
        const entries = Object.entries(data);
        if (!entries.length) throw new HttpError(422, 'VALIDATION_ERROR', 'ไม่มีข้อมูลที่ต้องแก้ไข');
        try {
          await sequelize.query(`UPDATE payment_accounts SET ${entries.map(([key]) => `${key} = ?`).join(', ')}, updated_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, { replacements: [...entries.map(([, value]) => value), req.auth?.userId ?? null, id], transaction });
        } catch (error) { duplicateGuard(error); }
        if (data.is_default === true) await ensureSingleDefault(transaction, id);
        await repairDefault(transaction);
      });
      const rows = await sequelize.query<Record<string, unknown>>(`SELECT ${columns} FROM payment_accounts WHERE id = ?`, { replacements: [id], type: QueryTypes.SELECT });
      res.json({ data: toDto(rows[0]!) });
    } catch (error) { next(error); }
  });

  router.delete('/:id', requirePermission('payment-accounts.manage'), async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      await sequelize.transaction(async (transaction) => {
        const rows = await sequelize.query<{ id: number }>('SELECT id FROM payment_accounts WHERE id = ? FOR UPDATE', { replacements: [id], transaction, type: QueryTypes.SELECT });
        if (!rows.length) throw new HttpError(404, 'ACCOUNT_NOT_FOUND', 'ไม่พบบัญชีนี้');
        const active = await sequelize.query<{ n: number }>('SELECT COUNT(*) AS n FROM payment_accounts WHERE is_active = TRUE AND id <> ?', { replacements: [id], transaction, type: QueryTypes.SELECT });
        if (Number(active[0]?.n ?? 0) === 0) throw new HttpError(409, 'LAST_ACTIVE_ACCOUNT', 'ต้องมีบัญชีที่เปิดใช้อย่างน้อย 1 บัญชี ลูกค้าจึงจะโอนเงินได้');
        await sequelize.query('DELETE FROM payment_accounts WHERE id = ?', { replacements: [id], transaction });
        await repairDefault(transaction);
      });
      res.status(204).end();
    } catch (error) { next(error); }
  });

  return router;
}
