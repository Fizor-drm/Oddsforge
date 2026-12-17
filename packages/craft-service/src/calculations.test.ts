import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import type { PricesFile } from '../../optimizer/src/cost.ts';
import { createService, type Response } from './service.ts';
import { duration } from './calculations.ts';
import { stepSchema } from './steps.ts';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const file = JSON.parse(readFileSync(join(import.meta.dirname, '__fixtures__', 'boots-2026-12-17.json'), 'utf8')) as PricesFile;
const source = { data, essences: [] };
const call = createService(source, file);
const now = new Date('2026-12-17');
const base = 'Boots_dex_int';
const targets = ['MovementVelocity', 'IncreasedLife', 'FireResistance'].map(m => ({ mod_id: base + '/' + m }));
const input = { base, ilvl: 82, targets };
const mods = targets.map(m => ({ ...m, tier_display: 1 }));
const item = { base, ilvl: 82, rarity: 'rare', mods: mods.slice(0, 2) };
function result(r: Response) {
  if (!r.ok) throw new Error(JSON.stringify(r.error));
  expect(JSON.parse(JSON.stringify(r))).toEqual(r);
  return r.result;
}

it('AC01/14/19/26: a price update between frontier and MDP cannot change either quote', () => {
  const mutable = structuredClone(file);
  const run = createService(source, mutable);
  const response = run('craft_plan', { ...input, include_mdp: true, budget_ex: 50, effort: 'deep' }, now, {
    progress: () => { mutable.prices.transmute = 10000; },
  });
  expect(mutable.prices.transmute).toBe(10000);
  const { frontier, mdp } = result(response);
  expect(mdp).toMatchObject({ strategy_model: 'adaptive_mdp', expected_cost_ex: expect.closeTo(7.622, 3),
    restart_cost_ex: 0, bound: 'exact', feasible: true, converged: true, stoppedEarly: false, withoutBones: false });
  if (!Array.isArray(frontier)) throw new Error('Missing frontier');
  expect(frontier).toHaveLength(5);
  expect(frontier[0]).toMatchObject({ expected_cost_ex: expect.closeTo(9.5981575, 7), expected_attempts: expect.closeTo(54.275, 5),
    cost_percentiles_ex: { p50: 7.0901, p80: 14.6098, p95: null }, warnings: ['COST_PERCENTILES_INEXACT'],
    probability_within_budget: { exact: false, lower: expect.closeTo(0.99734, 4) } });
  for (const p of frontier) {
    if (!p || typeof p !== 'object' || !('steps' in p)) throw new Error('Missing steps');
    const evaluate = (extra: object) => run('craft_evaluate', { base, ilvl: 82, steps: p.steps, ...extra }, now);
    const replay = evaluate({ budget_ex: 50 });
    expect(replay.snapshot_id).toBe(response.snapshot_id);
    expect(result(replay)).toEqual({ ...p, base_cost_ex: 0 });
    expect(result(evaluate({}))).not.toHaveProperty('probability_within_budget');
    expect(result(evaluate({ budget_ex: 0 })).probability_within_budget).toEqual({ exact: true, lower: 0, upper: 0 });
  }
});

it('AC08/09/10 rejects invalid tiers, item levels and conflicting families at the tool boundary', () => {
  const run = (targets: object[]) => call('craft_plan', { ...input, ilvl: 81, targets }, now);
  expect(run([{ ...targets[0], tier_display: 7 }])).toMatchObject({ error: { code: 'INVALID_TIER' } });
  expect(run([mods[0]!])).toMatchObject({ error: { code: 'ILVL_TOO_LOW', suggestions: [{ required_ilvl: 82 }] } });
  expect(call('craft_plan', { base: 'Amulets', ilvl: 82, targets: [
    { mod_id: 'Amulets/GlobalIncreaseMinionSpellSkillGemLevel' },
    { mod_id: 'Amulets/GlobalIncreaseSpellSkillGemLevel' },
  ] }, now))
    .toMatchObject({ error: { code: 'MOD_GROUP_CONFLICT' } });
});

it('AC18/25 honors exact price keys in both models and OR slots in fixed and adaptive goals', () => {
  const alternatives = targets.map((t, i) => i === 2 ? t : { ...t, slot: 0 });
  const opts = { targets: alternatives, exclude_currencies: ['transmute'], include_mdp: true };
  const r = result(call('craft_plan', { ...input, ...opts }, now));
  expect(r.mdp).toMatchObject({ feasible: true, policy_price_keys: expect.not.arrayContaining(['transmute']) });
  expect(JSON.stringify(r.frontier)).not.toContain('"price_key":"transmute"');
  expect(r.frontier).toEqual(expect.arrayContaining([expect.objectContaining({ steps: expect.any(Array) })]));
  for (const m of mods.slice(0, 2)) {
    const done = call('craft_from_item', { targets: alternatives, item: { ...item, mods: [m, mods[2]] } }, now);
    expect(result(done).decision).toBe('completed');
  }
});

it('AC11/12: retains probabilities without prices and rejects actions outside PlanStep', () => {
  const unpriced = createService(source, { ...file, prices: {} });
  const s = { currency: 'transmute', add: targets[0]!.mod_id };
  const run = (steps: object[]) => unpriced('craft_evaluate', { base, ilvl: 82, steps, budget_ex: 50 }, now);
  const r = result(run([s]));
  expect(r.success_probability_per_attempt).toBeGreaterThan(0);
  expect(r).toMatchObject({ expected_cost_ex: null, cost_percentiles_ex: null, warnings: ['MISSING_PRICE'] });
  expect(r).not.toHaveProperty('probability_within_budget');
  for (const steps of [[s, s], [{ ...s, currency: 'mirror' }], [{ ...s, minTierIndex: 0 }]])
    expect(run(steps)).toMatchObject({ error: { code: 'UNSUPPORTED_ACTION' } });
  expect(result(run([{ ...s, currency: 'regal' }]))).toMatchObject({
    success_probability_per_attempt: 0, expected_cost_ex: null, expected_attempts: null });
  expect(stepSchema.safeParse({ currency: 'greater-exalt', adds: targets.slice(0, 2) }).success).toBe(true);
  expect(stepSchema.safeParse({ currency: 'chaos', add: s.add, remove: targets[1]!.mod_id, constrain_to: 'prefix' }).success).toBe(true);
});

it('AC17/21 handles resolved text, rejects unknowns and returns zero on completion', () => {
  const item_text = 'Rarity: Rare\nKraken Crest\nMasked Greathelm\n--------\nItem Level: 81\n--------\n+219 to Armour';
  const text = (s: string) => call('craft_from_item', { item_text: s,
    targets: [{ mod_id: 'Helmets_str/LocalPhysicalDamageReductionRating' }] }, now);
  expect(text(item_text + '\nUnknown effect')).toMatchObject({ error: { code: 'UNRESOLVED_ITEM' } });
  expect(text('レアリティ: レア')).toMatchObject({ error: { code: 'UNSUPPORTED_LOCALE' } });
  for (const r of [text(item_text), call('craft_from_item', { item: { ...item, mods }, targets }, now)])
    expect(result(r)).toMatchObject({ decision: 'completed', expected_cost_ex: 0, next_action: null });
});

it('separates missing comparison prices, budget and locked items', () => {
  const finish = (extra: object) => result(call('craft_from_item', { item, targets, ...extra }, now));
  expect(finish({})).toMatchObject({ decision: 'indeterminate', next_action: { currency: 'exalt' } });
  expect(finish({ budget_ex: 0 }).decision).toBe('over_budget');
  expect(finish({ item: { ...item, mods: [{ ...mods[0], fractured: true, tier_display: 2 }] },
    targets: mods }).decision).toBe('infeasible');
});

it.each([[0, 100, 'restart_cheaper'], [0, 1, 'buy_cheaper'], [100, 100, 'continue']] as const)(
  'compares a white base at %s and a purchase at %s', (white_base_cost_ex, buy_price_ex, decision) => {
    const r = result(call('craft_from_item', { item, targets, white_base_cost_ex, buy_price_ex,
      sell_price_ex: 1, effort: 'deep' }, now));
    expect(r).toMatchObject({ decision, restart_cost_ex: 0, white_mdp: { restart_cost_ex: white_base_cost_ex },
      comparison: { buy_net_ex: buy_price_ex - 1 } });
  });

it('AC05/16 keeps effort caps and distinguishes no result from truncation', () => {
  expect(['quick', 'standard', 'deep'].map(effort => duration({ effort, max_millis: 99999 }))).toEqual([2000, 10000, 60000]);
  expect(call('craft_plan', input, now, { deadline: 0 })).toMatchObject({ error: { code: 'SEARCH_TIMEOUT' } });
});

it('does not use placeholder weights, but still recognizes a finished Rare without drawing', () => {
  const base = 'Amulets';
  const targets = [{ mod_id: 'Amulets/IncreasedLife', tier_display: 1 }];
  const goal = { base, ilvl: 100, targets };
  expect(call('craft_plan', goal, now)).toMatchObject({ assumed_weights: true, error: { code: 'UNKNOWN_WEIGHT' } });
  const item = { base, ilvl: 100, rarity: 'rare', mods: targets };
  expect(result(call('craft_from_item', { item, targets }, now))).toMatchObject({
    decision: 'completed', expected_cost_ex: 0, next_action: null,
  });
});
