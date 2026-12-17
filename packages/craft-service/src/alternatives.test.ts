import { expect, it } from 'vitest';
import { z } from 'zod';
import { data, call, file, input, item, mods, now, result, source, target, targets } from './__fixtures__/comparison.ts';
import { createService } from './service.ts';

const args = { ...input, budget_ex: 50 };
const run = (extra: object) => call('craft_alternatives', { ...args, ...extra }, now);

it('AC01/26 uses the same fixed plan, budget bounds and essence as craft_plan through a price update', () => {
  const mutable = structuredClone(file);
  const invoke = createService(source, mutable);
  const reply = invoke('craft_alternatives', args, now, { progress: () => { mutable.prices.transmute = 999; } });
  const plan = call('craft_plan', args, now);
  expect(mutable.prices.transmute).toBe(999);
  expect(reply.snapshot_id).toEqual(plan.snapshot_id);
  expect(result(reply)).toEqual(result(run({})));
  const plans = z.array(z.record(z.string(), z.json())).parse(result(plan).frontier);
  const rows = z.array(z.record(z.string(), z.json())).parse(result(reply).frontier);
  expect(rows[0]).toMatchObject({ ...plans[0], original: true, expected_cost_ex: expect.closeTo(9.5981575, 6) });
  expect(rows.at(-1)).toMatchObject({ closeness: { dropped: 1 }, changes: expect.arrayContaining([
    expect.objectContaining({ kind: 'dropped', to: null }),
  ]) });
});

it('AC14 requires a budget, including zero, and reports missing quotes', () => {
  expect(call('craft_alternatives', input, now)).toMatchObject({ ok: false, error: { field: 'budget_ex' } });
  expect(result(run({ budget_ex: 0 })).frontier).toMatchObject([{ original: true,
    probability_within_budget: { lower: 0, upper: 0, exact: true } }]);
  const empty = createService(source, { ...file, prices: {}, omens: {}, bones: {} });
  expect(empty('craft_alternatives', args, now)).toMatchObject({ error: { code: 'MISSING_PRICE' } });
});

it('AC25 pins the whole OR slot, explains tier changes, and honors exclusions', () => {
  const choices = [{ ...mods[0], pinned: true, slot: 5 }, { ...target('IncreasedMana'), tier_display: 1, slot: 5 }];
  const reply = run({ budget_ex: 40, targets: [...choices, ...mods.slice(1)], exclude_currencies: ['transmute'] });
  const rows = z.array(z.object({ changes: z.array(z.object({ kind: z.string(), slot: z.number().nullable(),
    pinned: z.boolean(), tiers_lowered: z.number().optional() })), step_results: z.array(z.object({ price_key: z.string() })) }))
    .parse(result(reply).frontier);
  expect(rows.length).toBeGreaterThan(1);
  for (const r of rows) {
    expect(r.changes).toHaveLength(3);
    expect(r.changes[0]).toMatchObject({ kind: 'kept', slot: 5, pinned: true, tiers_lowered: 0 });
    expect(r.step_results.map(step => step.price_key)).not.toContain('transmute');
  }
  expect(rows.some(r => r.changes.some(c => c.kind === 'tier_relaxed' && c.tiers_lowered! > 0))).toBe(true);
});

it('AC17/21 preserves held state, marks below-tier goals and quotes valid relaxations', () => {
  const reply = run({ item: { ...item, mods: [{ ...mods[0], tier_display: 2 }, ...mods.slice(1)] }, targets: mods });
  expect(result(reply)).toMatchObject({ restart_to: 'held_item', frontier: [
    { original: true, expected_cost_ex: null, warnings: ['HELD_TIER_TOO_LOW'] },
    { expected_cost_ex: 0, steps: [], changes: expect.arrayContaining([
      expect.objectContaining({ kind: 'tier_relaxed', tiers_lowered: 1 }),
    ]) },
  ] });
  expect(run({ item_text: 'レアリティ: レア' })).toMatchObject({ error: { code: 'UNSUPPORTED_LOCALE' } });
  expect(run({ item: { ...item, mods: [{ mod_id: 'unresolved', tier_display: 1 }] } }))
    .toMatchObject({ error: { code: 'UNKNOWN_MOD' } });
  const magic = run({ item: { ...item, rarity: 'magic', mods: mods.slice(0, 1) }, targets });
  expect(magic.warnings).toContain('HELD_ESSENCE_ALTERNATIVES_UNSUPPORTED');
  expect(result(magic).frontier).toEqual(expect.arrayContaining([expect.objectContaining({ original: true, feasible: true })]));
});

it('describes the old and new mod for a same-family swap', () => {
  const sourceMod = data.mods.get(mods[0]!.mod_id)!;
  const sibling = { ...sourceMod, id: 'Boots_dex_int/IncreasedMana',
    tiers: sourceMod.tiers.map(t => ({ ...t, weight: t.weight * 100 })) };
  const patch = { ...data, mods: new Map(data.mods).set(sibling.id, sibling) };
  const synthetic = createService({ ...source, data: patch }, file);
  const reply = synthetic('craft_alternatives', { ...args, budget_ex: 5, targets: [mods[0]] }, now);
  expect(result(reply).frontier).toEqual(expect.arrayContaining([expect.objectContaining({
    changes: [expect.objectContaining({ kind: 'swapped', from: mods[0], to: { mod_id: sibling.id, tier_display: 1 } })],
  })]));
});

it('AC21 keeps an already crafted regular essence on a completed Rare', () => {
  const existing = [mods[0], { ...target('Essence_IncreasedLife'), tier_display: 1 }, mods[2]];
  const reply = run({ targets: existing, item: { ...item, mods: existing }, budget_ex: 0 });
  expect(result(reply).frontier).toMatchObject([{ original: true, steps: [], expected_cost_ex: 0,
    probability_within_budget: { lower: 1, upper: 1, exact: true } }]);
});
