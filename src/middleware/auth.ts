import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { authService } from '../services/authService.js';
import { ApiError } from '../utils/errors.js';

export interface AuthPayload {
  sub: string;
  email: string;
  role: 'admin';
  iat?: number;
}

declare module 'express-serve-static-core' {
  interface Request {
    admin?: AuthPayload;
  }
}

const EXPIRED = 'Session expired. Please sign in again.';

export const requireAdmin: RequestHandler = (req, _res, next) => {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return next(ApiError.unauthorized());
  let payload: AuthPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET) as AuthPayload;
  } catch {
    return next(ApiError.unauthorized(EXPIRED));
  }
  if (payload.role !== 'admin') return next(ApiError.unauthorized());
  // Reject tokens for deleted admins and tokens issued before the last password change
  authService
    .tokensValidAfter(payload.sub)
    .then((validAfter) => {
      if (validAfter === null || (payload.iat ?? 0) < validAfter) return next(ApiError.unauthorized(EXPIRED));
      req.admin = payload;
      next();
    })
    .catch(next);
};
