import type { BankCode, PaymentConfig } from '../shared/game/types.ts';
import { processReceiptOcr, verifyAmount } from '../utils/ocrExtractor.ts';
import { evaluateReceiptRisk, storeReceiptBinary } from '../utils/receiptSecurity.ts';

export interface ReceiptVerificationJob {
  accountId: string;
  buffer: Buffer;
  magicType: 'jpeg' | 'png' | 'pdf';
  bankCode: BankCode;
  declaredAmountEtb: number;
  manualReferenceRaw: string;
  config: PaymentConfig;
}

export async function runReceiptVerificationWorker(job: ReceiptVerificationJob) {
  const ocr = await processReceiptOcr(job.buffer, job.magicType, job.bankCode, job.declaredAmountEtb, job.config);

  let extractedReference = ocr.extractedReference;
  let manualReferenceUsed = false;
  if (
    (ocr.ocrStatus === 'REF_NOT_FOUND' || ocr.ocrStatus === 'OCR_FAILED' || ocr.ocrStatus === 'PDF_NO_TEXT') &&
    job.manualReferenceRaw.length > 4
  ) {
    extractedReference = job.manualReferenceRaw;
    manualReferenceUsed = true;
  }

  const stored = await storeReceiptBinary(job.buffer, 'receipts', `rcpt_${job.accountId}`, job.magicType);
  const amountStatus = verifyAmount(job.declaredAmountEtb, ocr.detectedAmountEtb, job.config.amountToleranceEtb);

  return {
    ocr,
    extractedReference,
    manualReferenceUsed,
    stored,
    amountStatus,
    evaluateRisk: evaluateReceiptRisk,
  };
}
