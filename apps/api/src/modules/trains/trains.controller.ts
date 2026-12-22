import type { Request, Response } from 'express';
import * as trainsService from './trains.service';

export async function search(req: Request, res: Response) {
  const query = trainsService.parseSearchQuery(req.query as Record<string, unknown>);
  res.status(200).json({ query, journeys: await trainsService.searchJourneys(query) });
}

export async function getJourney(req: Request<{ journeyId: string }>, res: Response) {
  res.status(200).json(await trainsService.getJourney(req.params.journeyId));
}
