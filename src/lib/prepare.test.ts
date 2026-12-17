import { describe, expect, it } from 'vitest';
import { listMods, optimize } from './engine.ts';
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
    expect(result.plansEvaluated).toBe(21);
    expect(frontier).toEqual([
      { probability: 0.077417356971433, expected: 3.6078360999999997, perAttempt: 2.0193, expectedAttempts: 12.917 },
      { probability: 0.12307692307692308, expected: 39.577875000000006, perAttempt: 6.525, expectedAttempts: 8.125 },
    ]);
    const web = optimize({ data, prices }, 'Rings', 82, webRing);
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
