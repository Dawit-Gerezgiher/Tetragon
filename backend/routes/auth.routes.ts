import { Router } from 'express';
import { registerAuthHandlers } from '../controllers/auth.controller.ts';

const router = Router();
registerAuthHandlers(router);

export default router;
