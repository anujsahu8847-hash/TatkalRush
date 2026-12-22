import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../lib/httpError';
import { verifyToken } from '../modules/auth/auth.service';

// Teach TypeScript that our requests can carry a userId.
declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

// Put this in front of any route that needs a logged-in user.
// Expects the header:  Authorization: Bearer <token>
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const [scheme, token] = (req.headers.authorization ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    throw new HttpError(401, 'NO_TOKEN', 'Missing "Authorization: Bearer <token>" header');
  }
  req.userId = verifyToken(token);
  next();
}
