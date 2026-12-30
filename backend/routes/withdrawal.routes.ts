import { Router } from 'express';
import { registerWithdrawalHandlers } from '../controllers/withdrawal.controller.ts';

const router = Router();
registerWithdrawalHandlers(router);

export default router;
