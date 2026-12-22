import type { Request, Response } from 'express';
import * as bookingService from './booking.service';

export async function create(req: Request, res: Response) {
  const idempotencyKey = bookingService.parseIdempotencyKey(req.header('Idempotency-Key'));
  const input = bookingService.parseCreateBooking(req.body);
  const { booking, replayed } = await bookingService.createBooking(req.userId!, input, idempotencyKey);
  // 201 = created now. 200 = a retry; here is the booking you already made.
  res.status(replayed ? 200 : 201).json(booking);
}

export async function getByPnr(req: Request<{ pnr: string }>, res: Response) {
  res.status(200).json(await bookingService.getMyBooking(req.userId!, req.params.pnr));
}

export async function listMine(req: Request, res: Response) {
  res.status(200).json(await bookingService.listMyBookings(req.userId!));
}
