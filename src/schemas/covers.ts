import { z } from 'zod';
import type { CoverFindRequest } from '../models/index.ts';
import { defineInput } from '../middlewares/validate.ts';
import { relPath } from './common.ts';
import type { Accepts, Assert } from './common.ts';

const findBody = z.object({ rel: relPath, title: z.string().max(300).optional() });

export const coverFindInput = defineInput({ body: findBody });

export type _CoverChecks = [Assert<Accepts<typeof findBody, CoverFindRequest>>];
