import { Router } from 'express';
import { registerSocialHandlers } from '../controllers/social.controller.ts';

const router = Router();
registerSocialHandlers(router);

export default router;
