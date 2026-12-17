import type { Request, Response } from 'express';
import * as healthService from './health.service';

// Controller = translates HTTP <-> service. 200 if healthy, 503 if not.
export async function healthCheck(_req: Request, res: Response) {
  const report = await healthService.getHealth();
  res.status(report.status === 'ok' ? 200 : 503).json(report);
}
