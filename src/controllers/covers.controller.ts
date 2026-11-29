import type { Request, Response } from 'express';
import { inputOf } from '../middlewares/validate.ts';
import { coverFindInput } from '../schemas/index.ts';
import { coverStatus, findCoverOnline } from '../services/covers/coverService.ts';
import { asyncHandler } from '../utils/asyncHandler.ts';

export const coverStatusHandler = asyncHandler(async (_req: Request, res: Response) => {
  res.json(await coverStatus());
});

export const findCoverHandler = asyncHandler(async (req: Request, res: Response) => {
  const { rel, title } = inputOf(coverFindInput, req).body;
  res.json(await findCoverOnline(rel, title));
});
