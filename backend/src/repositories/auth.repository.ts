import { Op, type Transaction } from 'sequelize';
import { Permission, RefreshToken, Role, User, Warehouse } from '../models';

const principalIncludes = [
  {
    model: Role,
    as: 'roles',
    attributes: ['id', 'code', 'name'],
    through: { attributes: [] },
    include: [{ model: Permission, as: 'permissions', attributes: ['code'], through: { attributes: [] } }],
  },
  { model: Warehouse, as: 'warehouses', attributes: ['id', 'code', 'name', 'status'], through: { attributes: [] } },
] as const;

export class AuthRepository {
  async findUserByEmail(email: string) {
    return User.findOne({ where: { email }, include: principalIncludes as never });
  }

  async findUserById(userId: string, transaction?: Transaction) {
    return User.findByPk(userId, { include: principalIncludes as never, ...(transaction ? { transaction } : {}) });
  }

  async findRefreshTokenByHash(tokenHash: string, transaction: Transaction) {
    return RefreshToken.findOne({
      where: { tokenHash },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  }

  async hasLiveFamily(userId: string, familyId: string): Promise<boolean> {
    const count = await RefreshToken.count({
      where: { userId, familyId, revokedAt: null, expiresAt: { [Op.gt]: new Date() } },
    });
    return count > 0;
  }

  async revokeFamily(familyId: string, transaction?: Transaction, userId?: string): Promise<void> {
    await RefreshToken.update(
      { revokedAt: new Date() },
      { where: { familyId, revokedAt: null, ...(userId ? { userId } : {}) }, ...(transaction ? { transaction } : {}) },
    );
  }

  async listActiveWarehouses(): Promise<string[]> {
    const warehouses = await Warehouse.findAll({ where: { status: 'ACTIVE' }, attributes: ['id'], raw: true });
    return warehouses.map((warehouse) => String((warehouse as unknown as { id: string | number }).id));
  }

  async listAllPermissionCodes(): Promise<string[]> {
    const permissions = await Permission.findAll({ attributes: ['code'], raw: true });
    return permissions.map((permission) => String((permission as unknown as { code: string }).code));
  }
}

