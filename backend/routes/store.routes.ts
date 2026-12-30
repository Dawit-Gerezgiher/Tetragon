import { Router } from 'express';
import { registerStoreHandlers } from '../controllers/store.controller.ts';

const router = Router();
registerStoreHandlers(router);

export default router;
