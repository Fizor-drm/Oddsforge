import { withEstimates } from '../../../data/oddsforge/apply.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createExecutor } from './runtime.ts';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import type { PricesFile } from '../../optimizer/src/cost.ts';
import { syncSchema } from '../../craft-service/src/contracts.ts';
import { createService } from '../../craft-service/src/service.ts';

const read = (file: string): unknown => JSON.parse(readFileSync(join(SHIPPED_PATCH_DIR, file), 'utf8'));
const sync = syncSchema.parse(JSON.parse(readFileSync(join(import.meta.dirname, '../../../upstream-sync.json'), 'utf8')));
const prices = read('prices.json') as PricesFile;
const call = createService({ data: withEstimates(loadShippedPatch(SHIPPED_PATCH_DIR)), essences: read('essences.json') },
  prices, sync);
export const execute = createExecutor(call, prices, sync);
