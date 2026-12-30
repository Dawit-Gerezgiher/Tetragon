import { Router } from 'express';
import { registerReceiptHandlers } from '../controllers/receipt.controller.ts';

const router = Router();
registerReceiptHandlers(router);

export default router;
