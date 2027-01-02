import { Router } from 'express';
import { createRequireAuth } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';
import type { AuthService } from '../services/authService.js';
import type { ListService } from '../services/listService.js';
import type { TaskService } from '../services/taskService.js';
import { parseInput, taskQuerySchema } from '../validation.js';

export interface InviteRouterDeps {
  authService: AuthService;
  listService: ListService;
  taskService: TaskService;
}

export function createInviteRouter(deps: InviteRouterDeps): Router {
  const router = Router();
  const requireAuth = createRequireAuth(deps.authService);
  const acceptLimiter = createRateLimiter({
    windowMs: 5 * 60 * 1000,
    max: 60,
    keyFn: (req) => `invite-accept:${req.ip ?? 'unknown'}`,
  });

  // Публичное разрешение ссылки. Для гостевой ссылки сразу возвращает доску,
  // для ссылки родителя — только название и признак необходимости входа.
  router.get('/:token', (req, res) => {
    const context = deps.listService.getInviteContext(req.params.token);
    if (context.invite.kind === 'parent') {
      res.json({ kind: 'parent', list: { title: context.list.title } });
      return;
    }
    const filters = parseInput(taskQuerySchema, req.query);
    const { tasks, stats } = deps.taskService.listTasks(context.list.id, filters);
    res.json({
      kind: 'guest',
      list: {
        id: context.list.id,
        title: context.list.title,
        createdAt: context.list.created_at,
        updatedAt: context.list.updated_at,
      },
      stats,
      tasks,
    });
  });

  router.post('/:token/accept', acceptLimiter, requireAuth, (req, res) => {
    const rawToken = req.params.token;
    const token = Array.isArray(rawToken) ? rawToken[0] : rawToken;
    const result = deps.listService.acceptParentInvite(token, req.auth!.user.id);
    res.json(result);
  });

  return router;
}
