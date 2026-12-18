import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import { ApiError } from '../utils/errors.js';

export const notFoundHandler: RequestHandler = (req, _res, next) => next(new ApiError(404, 'NOT_FOUND', `No route for ${req.method} ${req.path}`));

/** Uniform error body: { error: { code, message, fields? } } */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  let e: ApiError;
  if (err instanceof ApiError) e = err;
  else if (err?.type === 'entity.parse.failed') e = ApiError.badRequest('Request body is not valid JSON');
  else if (err?.type === 'entity.too.large') e = new ApiError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  else if (err instanceof mongoose.Error.ValidationError) {
    const fields = Object.fromEntries(Object.entries(err.errors).map(([k, v]) => [k, v.message]));
    e = ApiError.badRequest('Please fix the highlighted fields', fields);
  } else if (err instanceof mongoose.Error.CastError) e = ApiError.notFound();
  else if (err?.code === 11000) e = ApiError.conflict('This record already exists');
  else {
    console.error(err);
    e = new ApiError(500, 'INTERNAL_ERROR', 'Something went wrong. Please try again.');
  }
  res.status(e.status).json({ error: { code: e.code, message: e.message, ...(e.fields ? { fields: e.fields } : {}) } });
};
