import { Router } from 'express';
import { getJourney, search } from './trains.controller';

// Public routes: you can search without logging in (like the real site).
export const trainsRouter = Router();
trainsRouter.get('/search', search);
trainsRouter.get('/journeys/:journeyId', getJourney);
