import bcrypt from 'bcrypt';
import { Op } from 'sequelize';
import type { Model } from 'sequelize';
import type { RequestHandler } from 'express';
import { sequelize } from '../config/database.js';
import { HttpError } from '../middlewares/http-error';
import { Permission, Role, RolePermission, User, UserRole, UserWarehouse, Warehouse } from '../models';

function publicUser(row: Model) {
  const value = row.get({ plain: true }) as Record<string, unknown> & { roles?: Array<{ code: string; name: string; permissions?: Array<{ code: string }> }>; warehouses?: Array<{ id: string | number; code: string; name: string }> };
  const permissions = [...new Set((value.roles ?? []).flatMap((role) => (role.permissions ?? []).map((permission) => permission.code)))];
  return {
    id: String(value.id), fullName: value.name, email: value.email, status: value.status,
    roles: (value.roles ?? []).map((role) => role.code), permissions,
    warehouses: value.warehouses ?? [], createdAt: value.createdAt,
  };
}

const includes = [
  { model: Role, as: 'roles', attributes: ['id', 'code', 'name'], through: { attributes: [] }, include: [{ model: Permission, as: 'permissions', attributes: ['code'] }] },
  { model: Warehouse, as: 'warehouses', attributes: ['id', 'code', 'name'], through: { attributes: [] } },
] as never;

export const usersController = {
  list: (async (req, res, next) => {
    try {
      const page = Math.max(1, Number(req.query.page ?? 1));
      const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20)));
      const result = await User.findAndCountAll({ include: includes, limit, offset: (page - 1) * limit, order: [['name', 'ASC']] });
      res.json({ data: result.rows.map((row) => publicUser(row as never)), meta: { page, pageSize: limit, totalItems: result.count, totalPages: Math.ceil(result.count / limit) } });
    } catch (error) { next(error); }
  }) as RequestHandler,

  options: (async (_req, res, next) => {
    try {
      const [roles, permissions, warehouses] = await Promise.all([
        Role.findAll({ attributes: ['id', 'code', 'name', 'description', 'isSystem'], include: [{ model: Permission, as: 'permissions', attributes: ['id', 'code', 'module', 'action', 'description'], through: { attributes: [] } }], order: [['name', 'ASC']] }),
        Permission.findAll({ attributes: ['id', 'code', 'module', 'action', 'description'], order: [['module', 'ASC'], ['action', 'ASC']] }),
        Warehouse.findAll({ where: { status: 'ACTIVE' }, attributes: ['id', 'code', 'name'], order: [['name', 'ASC']] }),
      ]);
      res.json({ data: { roles, permissions, warehouses } });
    } catch (error) { next(error); }
  }) as RequestHandler,

  create: (async (req, res, next) => {
    try {
      const { email, displayName, password, roleIds = [], warehouseIds = [], status = 'ACTIVE' } = req.body as { email: string; displayName: string; password: string; roleIds?: string[]; warehouseIds?: string[]; status?: 'ACTIVE' | 'INACTIVE' };
      if (!email?.trim() || !displayName?.trim() || !password || password.length < 12) throw new HttpError(400, 'VALIDATION_ERROR', 'Email, display name and a password of at least 12 characters are required');
      if (!Array.isArray(roleIds) || roleIds.length !== 1) throw new HttpError(400, 'VALIDATION_ERROR', 'Exactly one role is required');
      const roles = await Role.findAll({ where: { id: { [Op.in]: roleIds } } });
      if (roles.length !== new Set(roleIds.map(String)).size) throw new HttpError(400, 'VALIDATION_ERROR', 'One or more roles are invalid');
      const warehouses = warehouseIds.length ? await Warehouse.findAll({ where: { id: { [Op.in]: warehouseIds }, status: 'ACTIVE' } }) : [];
      if (warehouses.length !== new Set(warehouseIds.map(String)).size) throw new HttpError(400, 'VALIDATION_ERROR', 'One or more warehouses are invalid');
      const created = await sequelize.transaction(async (transaction) => {
        const user = await User.create({ name: displayName.trim(), email: email.trim().toLowerCase(), passwordHash: await bcrypt.hash(password, 12), status, passwordChangedAt: new Date() }, { transaction });
        await UserRole.bulkCreate(roles.map((role) => ({ userId: user.get('id'), roleId: role.get('id'), assignedBy: req.auth?.userId })), { transaction });
        if (warehouses.length) await UserWarehouse.bulkCreate(warehouses.map((warehouse) => ({ userId: user.get('id'), warehouseId: warehouse.get('id'), grantedBy: req.auth?.userId })), { transaction });
        return user;
      });
      const result = await User.findByPk(String(created.get('id')), { include: includes });
      res.status(201).json({ data: publicUser(result as never) });
    } catch (error) {
      if (error instanceof Error && error.name === 'SequelizeUniqueConstraintError') return next(new HttpError(409, 'DUPLICATE_USER', 'That email is already in use'));
      next(error);
    }
  }) as RequestHandler,

  update: (async (req, res, next) => {
    try {
      const { displayName, password, roleIds = [], warehouseIds = [], status } = req.body as { displayName?: string; password?: string; roleIds?: string[]; warehouseIds?: string[]; status?: 'ACTIVE' | 'INACTIVE' | 'LOCKED' };
      if (!displayName?.trim() || !Array.isArray(roleIds) || roleIds.length !== 1) throw new HttpError(400, 'VALIDATION_ERROR', 'Display name and exactly one role are required');
      if (password !== undefined && password !== '' && password.length < 12) throw new HttpError(400, 'VALIDATION_ERROR', 'Password must be at least 12 characters');
      if (status && !['ACTIVE', 'INACTIVE', 'LOCKED'].includes(status)) throw new HttpError(400, 'VALIDATION_ERROR', 'Invalid user status');
      const user = await User.findByPk(String(req.params.id));
      if (!user) throw new HttpError(404, 'USER_NOT_FOUND', 'User not found');
      const roles = await Role.findAll({ where: { id: { [Op.in]: roleIds } } });
      if (roles.length !== new Set(roleIds.map(String)).size) throw new HttpError(400, 'VALIDATION_ERROR', 'One or more roles are invalid');
      const warehouses = warehouseIds.length ? await Warehouse.findAll({ where: { id: { [Op.in]: warehouseIds }, status: 'ACTIVE' } }) : [];
      if (warehouses.length !== new Set(warehouseIds.map(String)).size) throw new HttpError(400, 'VALIDATION_ERROR', 'One or more warehouses are invalid');
      await sequelize.transaction(async (transaction) => {
        await user.update({ name: displayName.trim(), ...(status ? { status } : {}), ...(password ? { passwordHash: await bcrypt.hash(password, 12), passwordChangedAt: new Date() } : {}) }, { transaction });
        await UserRole.destroy({ where: { userId: user.get('id') }, transaction });
        await UserRole.bulkCreate(roles.map((role) => ({ userId: user.get('id'), roleId: role.get('id'), assignedBy: req.auth?.userId })), { transaction });
        await UserWarehouse.destroy({ where: { userId: user.get('id') }, transaction });
        if (warehouses.length) await UserWarehouse.bulkCreate(warehouses.map((warehouse) => ({ userId: user.get('id'), warehouseId: warehouse.get('id'), grantedBy: req.auth?.userId })), { transaction });
      });
      const result = await User.findByPk(String(user.get('id')), { include: includes });
      res.json({ data: publicUser(result as never) });
    } catch (error) { next(error); }
  }) as RequestHandler,

  rolePermissions: (async (req, res, next) => {
    try {
      const roleId = String(req.params.roleId);
      const role = await Role.findByPk(roleId, { attributes: ['id', 'code', 'name', 'description', 'isSystem'], include: [{ model: Permission, as: 'permissions', attributes: ['id', 'code'], through: { attributes: [] } }] });
      if (!role) throw new HttpError(404, 'ROLE_NOT_FOUND', 'Role not found');
      const value = role.get({ plain: true }) as { id: string | number; code: string; name: string; description?: string; isSystem: boolean; permissions?: Array<{ id: string | number; code: string }> };
      res.json({ data: { role: { id: String(value.id), code: value.code, name: value.name, description: value.description, isSystem: value.isSystem }, permissionIds: (value.permissions ?? []).map((permission) => String(permission.id)) } });
    } catch (error) { next(error); }
  }) as RequestHandler,

  updateRolePermissions: (async (req, res, next) => {
    try {
      const permissionIds = Array.isArray(req.body?.permissionIds) ? [...new Set(req.body.permissionIds.map(String))] : null;
      if (!permissionIds) throw new HttpError(400, 'VALIDATION_ERROR', 'permissionIds must be an array');
      const role = await Role.findByPk(String(req.params.roleId));
      if (!role) throw new HttpError(404, 'ROLE_NOT_FOUND', 'Role not found');
      if (Boolean(role.get('isSystem')) && String(role.get('code')) === 'SUPER_ADMIN') throw new HttpError(400, 'SYSTEM_ROLE_LOCKED', 'The SUPER_ADMIN role cannot be changed');
      const available = await Permission.findAll({ where: { id: { [Op.in]: permissionIds } }, attributes: ['id'] });
      if (available.length !== permissionIds.length) throw new HttpError(400, 'VALIDATION_ERROR', 'One or more permissions are invalid');
      await sequelize.transaction(async (transaction) => {
        await RolePermission.destroy({ where: { roleId: role.get('id') }, transaction });
        if (permissionIds.length) await RolePermission.bulkCreate(permissionIds.map((permissionId) => ({ roleId: role.get('id'), permissionId })), { transaction });
      });
      res.json({ data: { roleId: String(role.get('id')), permissionIds } });
    } catch (error) { next(error); }
  }) as RequestHandler,
};
