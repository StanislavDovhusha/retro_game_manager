import { Router } from 'express';
import {
  clearEmulatorCacheHandler,
  emulatorCacheHandler,
  emulatorProgressHandler,
  emulatorStatusHandler,
  launchGameHandler,
} from '../controllers/emulator.controller.ts';
import { validate } from '../middlewares/validate.ts';
import { emulatorLaunchInput, emulatorStatusInput } from '../schemas/index.ts';

const router = Router();

/** The emulator of the computer (desktop application only): is it installed, can the game be started; start it. */
router.get('/emulator', validate(emulatorStatusInput), emulatorStatusHandler);
router.post('/emulator/launch', validate(emulatorLaunchInput), launchGameHandler);
/** The preparation of a game for the emulator (a PlayStation .img for OpenEmu), polled while it runs. */
router.get('/emulator/progress', emulatorProgressHandler);
/** The games prepared for the emulator in the data folder: their size, and clearing them (the settings). */
router.get('/emulator/cache', emulatorCacheHandler);
router.post('/emulator/cache/clear', clearEmulatorCacheHandler);

export default router;
