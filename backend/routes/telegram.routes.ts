import { Router } from 'express';
import { registerTelegramHandlers } from '../controllers/telegram.controller.ts';

const router = Router();
registerTelegramHandlers(router);

export default router;
