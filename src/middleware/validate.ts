import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';
import { ApiError, type FieldErrors } from '../utils/errors.js';

/** Validates req.body and replaces it with the parsed (trimmed, defaulted) value. */
export const validateBody =
  (schema: ZodTypeAny): RequestHandler =>
  (req, _res, next) => {
    const result = schema.safeParse(req.body ?? {});
    if (result.success) {
      req.body = result.data;
      return next();
    }
    const fields: FieldErrors = {};
    for (const issue of result.error.issues) {
      const key = String(issue.path[0] ?? '_');
      if (!fields[key]) fields[key] = issue.message;
    }
    next(ApiError.badRequest('Please fix the highlighted fields', fields));
  };

export const validateIdParam =
  (param = 'id'): RequestHandler =>
  (req, _res, next) => {
    // 24-hex ObjectId only; anything else is simply "not found"
    if (!/^[a-f\d]{24}$/i.test(String(req.params[param]))) return next(ApiError.notFound());
    next();
  };
