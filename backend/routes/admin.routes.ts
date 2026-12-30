import { Router } from 'express';
import { registerAdminHandlers } from '../controllers/admin.controller.ts';

const router = Router();
registerAdminHandlers(router);

export default router;
