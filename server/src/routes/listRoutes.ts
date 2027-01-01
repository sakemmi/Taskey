import { Router } from 'express';
import type { RequestHandler } from 'express';
import { createRequireAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import type { AuthService } from '../services/authService.js';
import { listMetaFromAccess } from '../services/listService.js';
import type { ListService } from '../services/listService.js';
import type { TaskService } from '../services/taskService.js';
import {
  createListSchema,
  createTaskSchema,
  idSchema,
  parseInput,
  regenerateKeysSchema,
  redeemKeySchema,
  renameListSchema,
  reorderListsSchema,
  taskQuerySchema,
  taskReorderSchema,
  updateTaskSchema,
} from '../validation.js';

export interface ListRouterDeps {
  authService: AuthService;
  listService: ListService;
  taskService: TaskService;
}

export function createListsRouter(deps: ListRouterDeps): Router {
  const { authService, listService, taskService } = deps;
  const router = Router();
  router.use(createRequireAuth(authService));

  router.get('/', (req, res) => {
    res.json(listService.listForUser(req.auth!.user.id));
  });

  router.post('/', (req, res) => {
    const input = parseInput(createListSchema, req.body);
    const list = listService.createList(req.auth!.user.id, input.title);
    res.status(201).json({ list });
  });

  router.put('/reorder', (req, res) => {
    const input = parseInput(reorderListsSchema, req.body);
    listService.reorderLists(req.auth!.user.id, input.listIds);
    res.json(listService.listForUser(req.auth!.user.id));
  });

  router.get('/:listId/meta', (req, res) => {
    const userId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    const access = listService.requireAccess(userId, listId, 'view');
    res.json({ list: listMetaFromAccess(access) });
  });

  router.get('/:listId', (req, res) => {
    const userId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    const access = listService.requireAccess(userId, listId, 'view');
    const filters = parseInput(taskQuerySchema, req.query);
    const { tasks, stats } = taskService.listTasks(listId, filters);
    res.json({ list: listMetaFromAccess(access), stats, tasks });
  });

  router.patch('/:listId', (req, res) => {
    const userId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    listService.requireAccess(userId, listId, 'owner');
    const input = parseInput(renameListSchema, req.body);
    listService.renameList(listId, input.title);
    const updated = listService.requireAccess(userId, listId, 'owner');
    res.json({ list: listMetaFromAccess(updated) });
  });

  router.delete('/:listId', (req, res) => {
    const userId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    listService.requireAccess(userId, listId, 'owner');
    listService.deleteList(listId);
    res.status(204).end();
  });

  router.get('/:listId/keys', (req, res) => {
    const userId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    listService.requireAccess(userId, listId, 'owner');
    res.setHeader('Cache-Control', 'no-store');
    res.json(listService.getKeys(listId));
  });

  router.post('/:listId/keys/regenerate', (req, res) => {
    const userId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    listService.requireAccess(userId, listId, 'owner');
    const input = parseInput(regenerateKeysSchema, req.body);
    res.setHeader('Cache-Control', 'no-store');
    res.json(listService.regenerateKeys(listId, input.keyType));
  });

  router.get('/:listId/connections', (req, res) => {
    const userId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    listService.requireAccess(userId, listId, 'owner');
    res.json({ connections: listService.listConnections(listId) });
  });

  router.delete('/:listId/connections/:userId', (req, res) => {
    const ownerId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    const connectedUserId = parseInput(idSchema, req.params.userId);
    listService.requireAccess(ownerId, listId, 'owner');
    listService.disconnectUser(listId, connectedUserId);
    res.json({ connections: listService.listConnections(listId) });
  });

  router.post('/:listId/connections/:userId/restore', (req, res) => {
    const ownerId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    const connectedUserId = parseInput(idSchema, req.params.userId);
    listService.requireAccess(ownerId, listId, 'owner');
    listService.restoreUser(listId, connectedUserId);
    res.json({ connections: listService.listConnections(listId) });
  });

  router.put('/:listId/tasks/reorder', (req, res) => {
    const userId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    listService.requireAccess(userId, listId, 'edit');
    const input = parseInput(taskReorderSchema, req.body);
    taskService.reorderTasks(listId, input.taskIds);
    res.status(204).end();
  });

  router.post('/:listId/tasks', (req, res) => {
    const userId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    listService.requireAccess(userId, listId, 'edit');
    const input = parseInput(createTaskSchema, req.body);
    const task = taskService.createTask(listId, input);
    res.status(201).json({ task });
  });

  router.patch('/:listId/tasks/:taskId', (req, res) => {
    const userId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    const taskId = parseInput(idSchema, req.params.taskId);
    listService.requireAccess(userId, listId, 'edit');
    const input = parseInput(updateTaskSchema, req.body);
    const task = taskService.updateTask(listId, taskId, input);
    res.json({ task });
  });

  router.delete('/:listId/tasks/:taskId', (req, res) => {
    const userId = req.auth!.user.id;
    const listId = parseInput(idSchema, req.params.listId);
    const taskId = parseInput(idSchema, req.params.taskId);
    listService.requireAccess(userId, listId, 'edit');
    taskService.deleteTask(listId, taskId);
    res.status(204).end();
  });

  return router;
}

export function createAccessRouter(deps: {
  authService: AuthService;
  listService: ListService;
}): Router {
  const router = Router();
  router.use(createRequireAuth(deps.authService));
  const redeemLimiter: RequestHandler = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: 40,
    keyFn: (req) => `redeem:${req.auth?.user.id ?? req.ip ?? 'unknown'}`,
  });
  router.post('/redeem', redeemLimiter, (req, res) => {
    const input = parseInput(redeemKeySchema, req.body);
    const result = deps.listService.redeemKey(req.auth!.user.id, input.key);
    res.json(result);
  });
  return router;
}
