import { withEstimates } from '../../../data/oddsforge/apply.ts';
import { parentPort, workerData } from 'node:worker_threads';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import { createService, type Response } from '../../craft-service/src/service.ts';
import type { JobInput } from './jobs.ts';

const { name, args, now, deadline, file, sync } = workerData as JobInput;
const call = createService({ data: withEstimates(loadShippedPatch(SHIPPED_PATCH_DIR)), essences: null }, file, sync);
const progress = (value: Response) => { parentPort!.postMessage({ value, done: false }); };
const value = call(name, args, now, { deadline, progress });
parentPort!.postMessage({ value, done: true });
