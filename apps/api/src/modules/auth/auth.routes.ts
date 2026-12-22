import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { me, requestOtp, verifyOtp } from './auth.controller';

export const authRouter = Router();
authRouter.post('/otp/request', requestOtp);
authRouter.post('/otp/verify', verifyOtp);
authRouter.get('/me', requireAuth, me);
