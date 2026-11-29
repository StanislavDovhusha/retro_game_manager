import { Router } from 'express';
import { coverStatusHandler, findCoverHandler } from '../controllers/covers.controller.ts';
import { validate } from '../middlewares/validate.ts';
import { coverFindInput } from '../schemas/index.ts';

const router = Router();

/** Covers found online (OpenVGDB): the games being looked for, and "Find cover online" for one game. */
router.get('/covers/status', coverStatusHandler);
router.post('/covers/find', validate(coverFindInput), findCoverHandler);

export default router;
