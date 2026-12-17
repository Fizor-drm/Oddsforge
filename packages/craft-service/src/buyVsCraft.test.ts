import { expect, it } from 'vitest';
import { z } from 'zod';
import { comparePurchase } from './buyVsCraft.ts';
import { call, file, input, item, mods, now, result, source, target } from './__fixtures__/comparison.ts';
import { createService } from './service.ts';

const done = { id: 'finished', price_ex: 4, item };
const partial = { id: 'partial', price_ex: 1, item: { ...item, mods: mods.slice(0, 2) } };
const run = (candidates: object[], extra: object = {}) => call('craft_buy_vs_craft', { ...input, candidates, ...extra }, now);

it('AC17/21/26 keeps all held mods, isolates unreadable listings and explains a negative purchase ceiling', () => {
  const mutable = structuredClone(file);
  const invoke = createService(source, mutable);
  const junk = { ...item, mods: [...mods, { ...target('ColdResistance'), tier_display: 1 }] };
  const candidates = [
    { id: 'unknown', price_ex: 1, item_text: 'Rarity: Rare\nKraken Crest\nMasked Greathelm\n--------\nItem Level: 81\n--------\nUnknown effect' },
    { id: 'locale', price_ex: 2, item_text: 'レアリティ: レア' },
    { id: 'level', price_ex: 1, item: { ...item, ilvl: 83 } },
    { id: 'other', price_ex: 1, item: { ...item, base: 'Rings' } },
    done, { id: 'extra', price_ex: 0, item: junk },
  ];
  const reply = invoke('craft_buy_vs_craft', { ...input, candidates, budget_ex: 0 }, now, {
    progress: () => { mutable.prices.annul = 0; mutable.prices.chaos = 0; },
  });
  expect(mutable.prices.annul).toBe(0);
  const reference = call('craft_from_item', { item: junk, targets: input.targets }, now);
  expect(reply.snapshot_id).toBe(reference.snapshot_id);
  const cost = z.number().positive().parse(result(reference).expected_cost_ex);
  const craft = z.number().positive().parse(result(reply).craft_total_ex);
  expect(craft).toBeCloseTo(7.622, 3);
  expect(cost).toBeGreaterThan(craft);
  expect(result(reply).candidates).toMatchObject([
    ...['UNRESOLVED_ITEM', 'UNSUPPORTED_LOCALE', 'UNRESOLVED_ITEM', 'UNRESOLVED_ITEM'].map(code =>
      ({ decision: 'indeterminate', error: { code }, expected_total_ex: null, max_purchase_price_ex: null })),
    { id: 'finished', expected_finish_cost_ex: 0, expected_total_ex: 4, max_purchase_price_ex: craft,
      within_expected_budget: false, decision: 'buy_cheaper' },
    { id: 'extra', decision: 'craft_cheaper_even_if_free', expected_finish_cost_ex: cost,
      expected_total_ex: cost, max_purchase_price_ex: craft - cost },
  ]);
});

it('AC11/14 requires a price and state, keeps zero quotes distinct from missing data', () => {
  for (const candidate of [{ id: 'x', price_ex: 1 }, { id: 'x', item }, { ...done, item_text: 'both' }])
    expect(run([candidate])).toMatchObject({ ok: false });
  const empty = createService(source, { ...file, prices: {}, omens: {}, bones: {} });
  const reply = empty('craft_buy_vs_craft', { ...input, candidates: [partial, { ...done, price_ex: 0 }] }, now);
  expect(reply.warnings).toContain('MISSING_PRICE');
  expect(result(reply)).toMatchObject({ craft_total_ex: null, candidates: [
    { decision: 'indeterminate', expected_finish_cost_ex: null, expected_total_ex: null },
    { decision: 'indeterminate', expected_finish_cost_ex: 0, expected_total_ex: 0 },
  ] });
  expect(result(reply)).not.toHaveProperty('budget_ex');
});

it('includes the initial base once and passes the same restart cost into each policy', () => {
  const reply = run([partial], { base_cost_ex: 1 });
  const total = z.number().parse(result(reply).craft_total_ex);
  expect(total).toBeCloseTo(44.1937253, 5);
  expect(result(reply)).toMatchObject({ white_mdp: { restart_cost_ex: 1, expected_cost_ex: total - 1 },
    candidates: [{ finish: { restart_cost_ex: 1 }, expected_total_ex: expect.closeTo(23.3967979, 5) }] });
});

it.each(['upper', 'lower'] as const)('AC15/16 never ranks an unconverged %s bound as an exact price', bound => {
  const exact = { expected_cost_ex: 10, feasible: true, restart_cost_ex: 0,
    bound: 'exact', search_complete: true, converged: true } as const;
  const uncertain = { ...exact, bound, converged: false, search_complete: false };
  for (const r of [comparePurchase(uncertain, exact, 2), comparePurchase(exact, uncertain, 2)])
    expect(r).toMatchObject({ decision: 'indeterminate', max_purchase_price_ex: null });
});

it('AC25 recognizes an already finished alternative and isolates an unknown structured mod', () => {
  const choices = input.targets.map((t, i) => i < 2 ? { ...t, slot: 0 } : t);
  const reply = run([
    { id: 'bad', price_ex: 2, item: { ...item, mods: [{ mod_id: 'unknown', tier_display: 1 }] } },
    { ...done, item: { ...item, mods: mods.slice(1) } },
  ], { targets: choices, exclude_currencies: ['transmute'] });
  expect(result(reply)).toMatchObject({
    white_mdp: { policy_price_keys: expect.not.arrayContaining(['transmute']) },
    candidates: [{ decision: 'indeterminate', error: { code: 'UNKNOWN_MOD' } },
      { expected_finish_cost_ex: 0, expected_total_ex: 4 }],
  });
});
