import { Router } from 'express';
import { authenticate } from '../middlewares/authenticate';
import { requirePermission } from '../middlewares/authorize';
import { usersController } from '../controllers/users.controller';

export function createUsersRouter(): Router {
  const router = Router();
  router.use(authenticate);
  router.get('/', requirePermission('users.read'), usersController.list);
  router.get('/options', requirePermission('users.manage'), usersController.options);
  router.get('/roles/:roleId/permissions', requirePermission('users.manage'), usersController.rolePermissions);
  router.put('/roles/:roleId/permissions', requirePermission('users.manage'), usersController.updateRolePermissions);
  router.post('/', requirePermission('users.manage'), usersController.create);
  router.patch('/:id', requirePermission('users.manage'), usersController.update);
  router.put('/:id', requirePermission('users.manage'), usersController.update);
  return router;
}
