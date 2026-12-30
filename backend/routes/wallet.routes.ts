import { Router } from 'express';
import { registerWalletHandlers } from '../controllers/wallet.controller.ts';

const router = Router();
registerWalletHandlers(router);

export default router;
