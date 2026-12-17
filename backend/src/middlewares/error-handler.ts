import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { HttpError } from './http-error';

export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  void _next;
  if (error instanceof ZodError) {
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Request validation failed', details: error.flatten(), requestId: req.requestId },
      requestId: req.requestId,
    });
    return;
  }

  if (error instanceof HttpError) {
    res.status(error.status).json({
      error: { code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}), requestId: req.requestId },
      requestId: req.requestId,
    });
    return;
  }

  // body-parser rejects oversized bodies (e.g. an uncompressed slip photo) with type 'entity.too.large'.
  if (error && typeof error === 'object' && (error as { type?: string }).type === 'entity.too.large') {
    res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'ไฟล์ที่ส่งมีขนาดใหญ่เกินไป กรุณาลดขนาดรูปแล้วลองใหม่', requestId: req.requestId }, requestId: req.requestId });
    return;
  }

  // CORS errors intentionally do not expose stack or implementation details.
  const isCorsError = error instanceof Error && error.message === 'Origin is not allowed by CORS';
  const status = isCorsError ? 403 : 500;
  const code = isCorsError ? 'ORIGIN_FORBIDDEN' : 'INTERNAL_ERROR';
  const message = isCorsError ? 'Origin is not allowed' : 'An unexpected error occurred';
  if (status === 500) console.error('Unhandled API error', { requestId: req.requestId, error });
  res.status(status).json({ error: { code, message, requestId: req.requestId }, requestId: req.requestId });
};

