import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../lib/httpError';
import { logger } from '../lib/logger';

// Last middleware in the app. Express 5 sends errors thrown in async handlers here automatically.
// Known errors (HttpError) -> their status. Anything else -> 500, without leaking internals to the client.
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  // express.json() throws this when the body isn't valid JSON.
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: { code: 'BAD_JSON', message: 'Request body is not valid JSON' } });
    return;
  }
  logger.error({ err }, 'Unhandled error');
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Something went wrong' } });
}
