import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { create, getByPnr, listMine } from './booking.controller';

// Every booking route needs a logged-in user. (Week 3 adds the waiting-room admission check here.)
export const bookingRouter = Router();
bookingRouter.use(requireAuth);
bookingRouter.post('/', create);
bookingRouter.get('/', listMine);
bookingRouter.get('/:pnr', getByPnr);
