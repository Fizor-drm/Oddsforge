import { z } from 'zod';
import { stepOmenIds, type PricedStep } from '../../optimizer/src/cost.ts';
import type { Context } from './contracts.ts';
import { overridesSchema } from './snapshot.ts';

export const pricesSchema = z.strictObject({
  keys: z.array(z.string().trim().min(1).max(256)).min(1).max(500).optional(),
  overrides: overridesSchema.optional(),
});

const essenceFile = z.object({ essences: z.array(z.object({ tiers: z.record(z.string(), z.array(z.string())) })) });

// Discover supported omen keys even when the sheet omits one.
const actions: PricedStep[] = [
  { currency: 'greater-exalt' }, { currency: 'annul', omen: 'light' },
  { currency: 'desecrate', echoes: true },
];
for (const omen of ['sinistral', 'dextral'] as const) {
  actions.push({ currency: 'annul', omen }, { currency: 'perfect-essence', omen },
    { currency: 'chaos', omen: `whittling-${omen}` });
}
for (const constrainTo of ['prefix', 'suffix'] as const) {
  actions.push({ currency: 'exalt', constrainTo }, { currency: 'desecrate', constrainTo });
}
for (const boss of ['liege', 'blackblooded', 'sovereign'] as const) actions.push({ currency: 'desecrate', boss });

export function priceSheet({ prices, essences }: Context, { keys }: z.infer<typeof pricesSchema>) {
  const all = { ...prices.currency, ...prices.omens, ...prices.bones };
  const requested = new Set(keys ?? Object.keys(all));
  if (!keys) {
    for (const omen of actions.flatMap(stepOmenIds)) requested.add(omen);
    for (const orb of ['transmute', 'augment', 'regal', 'exalt', 'chaos']) {
      for (const tier of ['', '_greater', '_perfect']) requested.add(orb + tier);
    }
    for (const k of ['alchemy', 'annul', 'divine', 'vaal', 'jawbone', 'rib', 'collarbone',
      'jawbone_ancient', 'rib_ancient', 'collarbone_ancient']) requested.add(k);
    for (const { tiers } of essenceFile.parse(essences).essences) {
      for (const [tier, ids] of Object.entries(tiers)) {
        for (const id of ids) requested.add(`essence:${tier.toLowerCase()}:${id}`);
      }
    }
  }
  const missing = [...requested].filter(k => !Object.prototype.hasOwnProperty.call(all, k));
  const prices_ex = Object.fromEntries([...requested].filter(k => Object.prototype.hasOwnProperty.call(all, k)).map(k => [k, all[k]!]));
  return { prices_ex, missing, caveat: prices.meta?.caveat ?? null, assumed_weights: false };
}
