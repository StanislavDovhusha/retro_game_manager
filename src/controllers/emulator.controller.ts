import type { Request, Response } from 'express';
import { inputOf } from '../middlewares/validate.ts';
import { emulatorLaunchInput, emulatorStatusInput } from '../schemas/index.ts';
import { clearEmulatorCache, emulatorCache, emulatorProgress, emulatorStatus, launchGame } from '../services/emulatorService.ts';
import { asyncHandler } from '../utils/asyncHandler.ts';

export const emulatorStatusHandler = asyncHandler(async (req: Request, res: Response) => {
  res.json(await emulatorStatus(inputOf(emulatorStatusInput, req).query.rel));
});

export const launchGameHandler = asyncHandler(async (req: Request, res: Response) => {
  res.json(await launchGame(inputOf(emulatorLaunchInput, req).body.rel));
});

export const emulatorProgressHandler = asyncHandler(async (_req: Request, res: Response) => {
  res.json(emulatorProgress());
});

export const emulatorCacheHandler = asyncHandler(async (_req: Request, res: Response) => {
  res.json(await emulatorCache());
});

export const clearEmulatorCacheHandler = asyncHandler(async (_req: Request, res: Response) => {
  res.json(await clearEmulatorCache());
});
