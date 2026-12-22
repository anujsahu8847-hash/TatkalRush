import type { Request, Response } from 'express';
import * as authService from './auth.service';

// Controllers only read the request, call the service and send the response.

export async function requestOtp(req: Request, res: Response) {
  const { phone } = req.body ?? {};
  authService.assertPhone(phone);
  res.status(200).json(await authService.requestOtp(phone));
}

export async function verifyOtp(req: Request, res: Response) {
  const { phone, otp } = req.body ?? {};
  authService.assertPhone(phone);
  res.status(200).json(await authService.verifyOtp(phone, otp));
}

export async function me(req: Request, res: Response) {
  // req.userId is set by the requireAuth middleware.
  res.status(200).json(await authService.getMe(req.userId!));
}
