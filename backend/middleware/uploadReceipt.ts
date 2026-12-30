import type { NextFunction, Response } from 'express';
import multer from 'multer';
import { parsePositiveInt } from '../utils/helpers.ts';
import { getDb } from '../utils/store.ts';
import type { AuthedRequest } from './authMiddleware.ts';

const MAX_RECEIPT_SIZE_MB = parsePositiveInt(process.env.MAX_RECEIPT_SIZE_MB, 5);

export const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_RECEIPT_SIZE_MB * 1024 * 1024,
  },
});

export function handleReceiptSingleUpload(req: AuthedRequest, res: Response, next: NextFunction): void {
  upload.single('receipt')(req, res, (err: unknown) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: `Receipt file exceeds ${getDb().paymentConfig.maxReceiptSizeMb} MB limit.` });
        return;
      }
      res.status(400).json({ error: 'Invalid upload request.' });
      return;
    }
    next();
  });
}
