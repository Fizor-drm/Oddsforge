import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import { asFault, Fault, type Sync } from '../../craft-service/src/contracts.ts';
import { duration } from '../../craft-service/src/calculations.ts';
import { computations, type createService, type Response } from '../../craft-service/src/service.ts';
import type { PricesFile } from '../../optimizer/src/cost.ts';

export interface JobInput {
  name: keyof typeof computations; args: unknown; now: Date; deadline: number; file: PricesFile; sync: Sync;
}
interface Job {
  key: string; input: JobInput; timer: NodeJS.Timeout;
  clients: Set<(result: Response) => void>;
  worker?: Worker; partial?: Response;
}

// One scheduler per immutable data/price snapshot. Joining a job shares its remaining clock.
export function createJobs(call: ReturnType<typeof createService>, prices: PricesFile, sync: Sync, limit = 2) {
  const file = structuredClone(prices);
  const jobs = new Map<string, Job>();
  const cache = new Map<string, Response>();
  let active = 0;
  let started = 0;
  function failure(job: Job, error: Fault) {
    const { name, now } = job.input;
    return call(name, {}, now, { failure: error });
  }
  function finish(job: Job, result?: Response) {
    if (jobs.get(job.key) !== job) return;
    jobs.delete(job.key);
    clearTimeout(job.timer);
    if (job.worker) {
      // Keep the slot occupied until the thread has actually exited.
      void job.worker.terminate().finally(() => { active--; pump(); });
    }
    if (!result) return;
    if (result.ok && result.search_complete) {
      if (cache.size >= 64) cache.delete(cache.keys().next().value!);
      cache.set(job.key, result);
    }
    for (const send of job.clients) send(result);
  }
  function expire(job: Job) {
    finish(job, job.partial ? { ...job.partial, search_complete: false,
      warnings: [...new Set([...job.partial.warnings, 'SEARCH_TIMEOUT'])] }
      : failure(job, new Fault('SEARCH_TIMEOUT', 'Increase the search budget.', 'max_millis')));
  }
  function pump() {
    for (const job of jobs.values()) {
      if (active >= limit) break;
      if (job.worker) continue;
      if (job.input.deadline <= Date.now()) { expire(job); continue; }
      const failed = () => {
        if (jobs.get(job.key) === job) finish(job, job.partial ??
          failure(job, new Fault('UNSUPPORTED_ACTION', 'Calculation worker failed.', 'request')));
      };
      try {
        const worker = new Worker(join(import.meta.dirname, 'worker.ts'), { workerData: job.input });
        job.worker = worker;
        active++;
        started++;
        worker.on('message', ({ value, done }: { value: Response; done: boolean }) => {
          if (done) finish(job, value);
          else job.partial = value;
        });
        worker.once('error', failed);
        worker.once('exit', failed);
      } catch { failed(); }
    }
  }
  async function run(name: JobInput['name'], args: unknown, now: Date, signal: AbortSignal): Promise<Response> {
    signal.throwIfAborted();
    const parsed = computations[name].safeParse(args);
    if (!parsed.success) return call(name, {}, now, { failure: asFault(parsed.error) });
    const key = JSON.stringify([now.toISOString().slice(0, 10), name, parsed.data]);
    const hit = cache.get(key);
    if (hit) return { ...structuredClone(hit), executed_at: now.toISOString() };
    let job = jobs.get(key);
    if (!job) {
      const millis = duration(parsed.data);
      const input = { name, args: parsed.data, now, deadline: Date.now() + millis, file, sync };
      // Leave a little time for message delivery before the advertised wall-clock cap.
      const timer = setTimeout(() => { expire(pending); }, Math.max(1, millis - Math.min(50, millis * 0.05)));
      const pending: Job = { key, input, clients: new Set(), timer };
      jobs.set(key, pending);
      job = pending;
    }
    const current = job;
    return new Promise((resolve, reject) => {
      function send(result: Response) {
        signal.removeEventListener('abort', cancel);
        resolve({ ...structuredClone(result), executed_at: now.toISOString() });
      }
      function cancel() {
        current.clients.delete(send);
        if (!current.clients.size) finish(current);
        reject(signal.reason instanceof Error ? signal.reason : new Error('Cancelled'));
      }
      current.clients.add(send);
      signal.addEventListener('abort', cancel, { once: true });
      pump();
    });
  }
  return { run, stats: () => ({ active, started, pending: jobs.size, cached: cache.size }) };
}
