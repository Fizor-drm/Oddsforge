import { describe, expect, it } from 'vitest';
import { listMods, optimize, optimizeItemMarkov } from './engine.ts';
import { createService } from '../../packages/craft-service/src/service.ts';
import { loadShippedPatch } from '../../packages/engine/src/loadPatch.ts';
import { loadFrozenPrices } from '../../packages/optimizer/src/frozenPrices.ts';
import { optimizePareto } from '../../packages/optimizer/src/optimize.ts';
import { prepareOptimize } from '../../packages/craft-service/src/prepare.ts';

const data = loadShippedPatch('data/patches/0.5.0');
const prices = loadFrozenPrices();
const ring = [
  { modId: 'Rings/IncreasedMana', minTierIndex: 9 },
  { modId: 'Rings/FireResistance', minTierIndex: 5 },
];
const webRing = ring.map(({ modId }) => ({ modId, tierDisplay: 3 }));

it('AC27: the MCP pool returns the same display tiers and level gates as Web', () => {
  const call = createService({ data, essences: { essences: [] } }, { prices: {}, unit: 'exalt-equivalent' });
  const mod_id = 'Rings/FireResistance';
  const web = listMods(data, 'Rings').suffixes.find(m => m.id === mod_id)!;
  const response = call('craft_mod_pool', { base: 'Rings', ilvl: 82, mod_id }, new Date('2026-12-17'));
  expect(web.tiers.length).toBeGreaterThan(1);
  expect(response).toMatchObject({ ok: true, result: { suffixes: [{ mod_id,
    tiers: web.tiers.filter(t => t.ilvl <= 82).map(t => ({ tier_display: t.display, required_ilvl: t.ilvl })),
  }] } });
});

describe('from-white preparation on the frozen patch and price sheet', () => {
  it('keeps the Greater Insulation alternative in the Fire Resistance slot and matches the Web frontier', () => {
    const { base, tiers } = prepareOptimize(data, prices, 'Rings', 82, ring);
    expect(tiers).toEqual([
      { ...ring[0], slot: 0 }, { ...ring[1], slot: 1 },
      { modId: 'Rings/Essence_FireResistance', minTierIndex: 2, slot: 1, essenceTwin: true },
    ]);
    const result = optimizePareto(data, prices, base, tiers, { level: 82 });
    const frontier = result.frontier.map(({ probability, cost }) => ({ probability, ...cost }));
    const call = createService({ data, essences: [] }, { prices: prices.currency, omens: prices.omens,
      ...(prices.bones && { bones: prices.bones }), unit: 'exalt-equivalent' });
    const reply = call('craft_plan', { base: 'Rings', ilvl: 82,
      targets: webRing.map(t => ({ mod_id: t.modId, tier_display: t.tierDisplay })) }, new Date());
    expect(reply).toMatchObject({ ok: true, result: { frontier: frontier.map(p => ({
      expected_cost_ex: p.expected, success_probability_per_attempt: p.probability, expected_attempts: p.expectedAttempts,
    })) } });
    expect(result.plansEvaluated).toBe(21);
    expect(frontier).toEqual([
      { probability: 0.077417356971433, expected: 3.6078360999999997, perAttempt: 2.0193, expectedAttempts: 12.917 },
      { probability: 0.12307692307692308, expected: 39.577875000000006, perAttempt: 6.525, expectedAttempts: 8.125 },
    ]);
    const web = optimize({ data, prices }, 'Rings', 82, webRing);
    const alternatives = call('craft_alternatives', { base: 'Rings', ilvl: 82, budget_ex: 10,
      targets: webRing.map(t => ({ mod_id: t.modId, tier_display: t.tierDisplay, pinned: true })) }, new Date());
    expect(alternatives).toMatchObject({ ok: true, result: { frontier: [{
      original: true, expected_cost_ex: web.frontier[0]!.expected,
      success_probability_per_attempt: web.frontier[0]!.probability,
    }] } });
    expect(web.frontier.map(({ probability, expected, perAttempt, expectedAttempts }) =>
      ({ probability, expected, perAttempt, expectedAttempts }))).toEqual(frontier);
  });

  it('omits a twin unavailable by level, policy, or price', () => {
    const policy = { excluded: new Set(['essence_greater']) };
    const unpriced = { ...prices, currency: {} };
    for (const { tiers } of [
      prepareOptimize(data, prices, 'Rings', 59, ring),
      prepareOptimize(data, prices, 'Rings', 82, ring, { policy }),
      prepareOptimize(data, unpriced, 'Rings', 82, ring),
    ]) expect(tiers).toEqual([{ ...ring[0], slot: 0 }, { ...ring[1], slot: 1 }]);
  });

  it('makes a rune-only target rollable in both planners without changing the original pool', () => {
    const modId = 'Gloves_dex/Rune_marksman_ProjectileDamage';
    const opts = { runes: ['kolrs-hunt'] };
    const { base, tiers } = prepareOptimize(data, prices, 'Gloves_dex', 82, [{ modId, minTierIndex: 0 }], opts);
    expect(base.pools.normal.prefixes).toContain(modId);
    expect(data.bases.get('Gloves_dex')!.pools.normal.prefixes).not.toContain(modId);
    const result = optimizePareto(data, prices, base, tiers, { level: 82 });
    const web = optimize({ data, prices }, 'Gloves_dex', 82, [{ modId, tierDisplay: data.mods.get(modId)!.tiers.length }], opts);
    expect(web.assumedOdds).toBe(true);
    expect(result.frontier.length).toBeGreaterThan(0);
    expect(web.frontier.map((p) => p.probability)).toEqual(result.frontier.map((p) => p.probability));
  });
});

it.each([1, 2, 6])('AC01/08 matches Web at Movement Speed T%s', tierDisplay => {
  const base = 'Boots_str', modId = base + '/MovementVelocity';
  const eng = { data, prices };
  const targets = [{ modId, tierDisplay }, { modId: base + '/FireResistance', tierDisplay: 3 },
    { modId: base + '/IncreasedLife', tierDisplay: 3 }];
  const web = optimize(eng, base, 82, targets);
  const call = createService({ data, essences: [] }, { prices: prices.currency, omens: prices.omens,
    ...(prices.bones && { bones: prices.bones }), unit: 'exalt-equivalent' });
  const response = call('craft_plan', { base, ilvl: 82, include_mdp: tierDisplay === 2, effort: 'deep',
    targets: targets.map(t => ({ mod_id: t.modId, tier_display: t.tierDisplay })) }, new Date());
  expect(web.frontier.length).toBeGreaterThan(0);
  expect(response).toMatchObject({ ok: true, result: { frontier: web.frontier.map(p => ({
    expected_cost_ex: p.expected, success_probability_per_attempt: p.probability,
  })) } });
  if (tierDisplay === 2) {
    const adaptive = optimizeItemMarkov(eng, { baseId: base, level: 82, rarity: 'normal', prefixes: [], suffixes: [] },
      targets, { restartCost: 0 });
    expect(adaptive.feasible).toBe(true);
    expect(response).toMatchObject({ result: { mdp: { bound: adaptive.bound, expected_cost_ex: adaptive.expectedCost } } });
  }
});
