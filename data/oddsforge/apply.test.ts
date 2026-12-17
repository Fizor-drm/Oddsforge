import { expect, it } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../packages/engine/src/loadPatch.ts';
import { assumedWeightsFor } from '../../packages/engine/src/assumedWeights.ts';
import { execute } from '../../packages/mcp/src/shipped.ts';
import { withEstimates } from './apply.ts';
import weights from './weights.json' with { type: 'json' };

const raw = loadShippedPatch(SHIPPED_PATCH_DIR);
const data = withEstimates(raw);

it('resolves all 124 audited tiers without altering upstream or unrelated weights', () => {
  expect(new Set(weights.estimates.map(x => x.id)).size).toBe(60);
  expect(weights.estimates).toHaveLength(124);
  for (const row of weights.estimates) {
    const tier = data.mods.get(row.id)?.tiers.find(t => t.name === row.name && t.ilvl === row.ilvl);
    expect(tier).toMatchObject({ weight: row.weight, weightSource: 'inferred:oddsforge-side-ilvl-median' });
    expect(row.n).toBeGreaterThanOrEqual(5);
    expect(row.weight).toBeGreaterThan(1);
  }
  expect(assumedWeightsFor(raw, 'TwoHand_Swords').hasPlaceholder).toBe(true);
  expect(assumedWeightsFor(data, 'TwoHand_Swords')).toMatchObject({ poolAssumed: true, hasPlaceholder: false });
  expect(data.mods.get('TwoHand_Swords/LocalPhysicalDamage')).toBe(raw.mods.get('TwoHand_Swords/LocalPhysicalDamage'));
  expect(data.bases.get('Boots_dex_int')).toBe(raw.bases.get('Boots_dex_int'));
});

it('prefers upstream corrections, skips other patches and never doubles an abyss pool', () => {
  const id = 'TwoHand_Swords/MaximumRage';
  const mod = raw.mods.get(id)!;
  const actual = { ...mod, tiers: mod.tiers.map(t => ({ ...t, weight: 999, weightSource: 'verified' })) };
  expect(withEstimates({ ...raw, mods: new Map(raw.mods).set(id, actual) }).mods.get(id)).toBe(actual);
  const other = { ...raw, patch: 'next' };
  expect(withEstimates(other)).toBe(other);
  expect(data.mods.size - raw.mods.size).toBe(67);
  const twice = withEstimates(data);
  expect(twice.mods.size).toBe(data.mods.size);
  for (const [baseId, base] of data.bases) expect(twice.bases.get(baseId)).toBe(base);
  const key = 'Gloves_dex/Desecrated_AbyssModGlovesAmanamuSuffixCurseAreaOfEffect';
  expect(data.bases.get('Gloves_dex')?.pools.desecrated.suffixes).toContain(key);
  expect(data.mods.get(key)).toMatchObject({ source: 'desecrated', tags: ['amanamu_mod'],
    tiers: [{ ilvl: 65, weight: 2500, ranges: [[12,20]] }] });
  expect(data.mods.has(key.replace('Gloves_dex', 'Gloves_str'))).toBe(false);
});

it('runs the Greatsword request in the shipped worker and replays its cheapest plan', async () => {
  const base = 'TwoHand_Swords';
  const targets = ['LocalPhysicalDamage', 'LocalPhysicalDamagePercent', 'LocalAccuracyRating',
    'LocalIncreasedAttackSpeed', 'PerfectEssence_IncreaseSocketedGemLevel']
    .map((id,i) => ({ mod_id: base + '/' + id, tier_display: [2,3,6,3,1][i] }));
  const signal = new AbortController().signal;
  const reply = await execute('craft_plan', { base, ilvl: 80, targets, effort: 'deep', include_mdp: false }, signal);
  expect(reply).toMatchObject({ ok: true, assumed_weights: true, search_complete: true });
  if (!reply.ok || !Array.isArray(reply.result.frontier)) throw new Error('Missing frontier');
  const [first] = reply.result.frontier;
  expect(first.steps).toContainEqual(expect.objectContaining({ currency: 'perfect-essence', add: targets[4]!.mod_id }));
  const replay = await execute('craft_evaluate', { base, ilvl: 80, steps: first.steps }, signal);
  expect(replay).toMatchObject({ ok: true, assumed_weights: true, result: { expected_cost_ex: first.expected_cost_ex } });
}, 90000);
