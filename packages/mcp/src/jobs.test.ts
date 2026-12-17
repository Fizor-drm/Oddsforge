import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';
import { createService } from '../../craft-service/src/service.ts';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import type { PricesFile } from '../../optimizer/src/cost.ts';
import { createJobs } from './jobs.ts';

const file = JSON.parse(readFileSync(join(import.meta.dirname,
  '../../craft-service/src/__fixtures__/boots-2026-12-17.json'), 'utf8')) as PricesFile;
const sync = { upstream_commit: 'a'.repeat(40), synced_at: '2026-12-17T00:00:00Z' };
const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const service = createService({ data, essences: null }, file, sync);
const base = 'Boots_dex_int';
const targets = ['MovementVelocity', 'IncreasedLife', 'FireResistance', 'ColdResistance', 'Dexterity']
  .map(m => ({ mod_id: base + '/' + m }));
const input = { base, targets, ilvl: 82, include_mdp: true };
const now = new Date();

it('AC05/16 quick returns a partial frontier while a long MDP is still pending', async () => {
  const jobs = createJobs(service, file, sync);
  const began = Date.now();
  const reply = await jobs.run('craft_plan', { ...input, effort: 'quick' }, now, new AbortController().signal);
  expect(Date.now() - began).toBeLessThanOrEqual(2000);
  expect(reply).toMatchObject({ ok: true, search_complete: false, warnings: expect.arrayContaining([expect.stringMatching(/SEARCH_/)]),
    result: { mdp: { strategy_model: 'adaptive_mdp', converged: false }, frontier: expect.arrayContaining([expect.objectContaining({ strategy_model: 'fixed_restart' })]) } });
  expect(jobs.stats().cached).toBe(0);
});

it('AC22 terminates a running thread on last cancellation, deduplicates, queues and caches', async () => {
  const jobs = createJobs(service, file, sync, 1);
  const first = new AbortController(), second = new AbortController();
  const run = (signal: AbortSignal) => jobs.run('craft_plan', { ...input, effort: 'deep' }, now, signal);
  const one = run(first.signal), two = run(second.signal);
  const queued = () => jobs.run('craft_plan', { ...input, targets: targets.slice(0, 3), include_mdp: false },
    now, new AbortController().signal);
  const next = queued();
  await delay(500);
  expect(jobs.stats()).toMatchObject({ active: 1, pending: 2, started: 1 });
  first.abort();
  await expect(one).rejects.toBeDefined();
  expect(jobs.stats().pending).toBe(2);
  second.abort();
  await expect(two).rejects.toBeDefined();
  expect(await next).toMatchObject({ ok: true, search_complete: true });
  await vi.waitFor(() => { expect(jobs.stats().active).toBe(0); });
  expect(await queued()).toEqual(await next);
  expect(jobs.stats()).toEqual({ started: 2, cached: 1, active: 0, pending: 0 });
});

it('AC05/16 returns the original alternative and a warning inside the quick deadline', async () => {
  const jobs = createJobs(service, file, sync);
  const began = Date.now();
  const reply = await jobs.run('craft_alternatives', {
    base, ilvl: 82, effort: 'quick', budget_ex: 50,
    targets: targets.slice(0, 4).map(t => ({ ...t, tier_display: 1 })),
  }, now, new AbortController().signal);
  expect(Date.now() - began).toBeLessThanOrEqual(2000);
  expect(reply).toMatchObject({ ok: true, search_complete: false,
    warnings: expect.arrayContaining(['SEARCH_TRUNCATED']), result: {
      frontier: expect.arrayContaining([expect.objectContaining({ original: true, search_complete: false })]),
    } });
  expect(jobs.stats().cached).toBe(0);
});

it('AC05/21 keeps completion and parse errors even when the white MDP exceeds the deadline', async () => {
  const jobs = createJobs(service, file, sync);
  const mods = targets.map(t => ({ ...t, tier_display: 1 }));
  const reply = await jobs.run('craft_buy_vs_craft', { base, ilvl: 82, targets: mods, effort: 'quick', candidates: [
    { id: 'done', item: { base, ilvl: 82, rarity: 'rare', mods }, price_ex: 4 },
    { id: 'bad', item_text: 'レアリティ: レア', price_ex: 1 },
  ] }, now, new AbortController().signal);
  expect(reply).toMatchObject({ ok: true, search_complete: false, result: { candidates: [
    { expected_finish_cost_ex: 0, expected_total_ex: 4, decision: 'indeterminate' },
    { error: { code: 'UNSUPPORTED_LOCALE' }, decision: 'indeterminate' },
  ] } });
});
