import { z } from 'zod';
import type { PlanStep } from '../../engine/src/plan.ts';
import type { ItemBase, PatchData } from '../../engine/src/types.ts';
import { essenceLevelOf } from '../../optimizer/src/cost.ts';
import { Fault } from './contracts.ts';
import { poolIds, requireMod, targetSchema } from './targets.ts';

const id = z.string().min(1).max(256);
const side = z.enum(['prefix', 'suffix']);
const tier = z.enum(['base', 'greater', 'perfect']).optional();
const draw = targetSchema.omit({ slot: true });
const add = { add: id, tier_display: draw.shape.tier_display, tier };
const constrain_to = side.optional();
export const stepSchema = z.discriminatedUnion('currency', [
  z.strictObject({ currency: z.literal('transmute'), ...add }),
  z.strictObject({ currency: z.literal('augment'), ...add }),
  z.strictObject({ currency: z.literal('regal'), ...add }),
  z.strictObject({ currency: z.literal('exalt'), ...add, constrain_to }),
  z.strictObject({ currency: z.literal('greater-exalt'), adds: z.tuple([draw, draw]), tier }),
  z.strictObject({ currency: z.literal('alchemy'), adds: z.array(id).min(1).max(4) }),
  z.strictObject({ currency: z.literal('chaos'), remove: id, ...add, constrain_to,
    omen: z.enum(['none', 'whittling', 'sinistral', 'dextral', 'whittling-sinistral', 'whittling-dextral']).optional() }),
  z.strictObject({ currency: z.literal('annul'), remove: id,
    omen: z.enum(['none', 'light', 'sinistral', 'dextral']).optional() }),
  z.strictObject({ currency: z.literal('desecrate'), add: id, constrain_to,
    boss: z.enum(['blackblooded', 'liege', 'sovereign']).optional() }),
  z.strictObject({ currency: z.literal('essence'), add: id, tier_display: draw.shape.tier_display }),
  z.strictObject({ currency: z.literal('perfect-essence'), add: id, remove: id,
    omen: z.enum(['none', 'sinistral', 'dextral']).optional() }),
  z.strictObject({ currency: z.literal('throwaway'), orb: z.enum(['regal', 'exalt']),
    throwaway: z.strictObject({ id, side }), tier, constrain_to }),
]);
type Step = z.infer<typeof stepSchema>;

export function encodeStep(data: PatchData, step: PlanStep): Step {
  const display = (id: string, index = 0) => data.mods.get(id)!.tiers.length - index;
  switch (step.currency) {
    case 'greater-exalt':
      return stepSchema.parse({ ...step, adds: step.adds.map(t =>
        ({ mod_id: t.modId, tier_display: display(t.modId, t.minTierIndex) })) });
    case 'essence':
      return { currency: step.currency, add: step.add, tier_display: display(step.add, step.essenceTier) };
    default: {
      const { constrainTo, minTierIndex, ...rest } = { constrainTo: undefined, minTierIndex: undefined, ...step };
      return stepSchema.parse({ ...rest, ...(constrainTo && { constrain_to: constrainTo }),
        ...('add' in step && minTierIndex !== undefined ? { tier_display: display(step.add, minTierIndex) } : {}) });
    }
  }
}

export function decodeSteps(data: PatchData, base: ItemBase, steps: Step[]): PlanStep[] {
  const ids = poolIds(base);
  return steps.map((s, i): PlanStep => {
    const field = `steps[${i}]`;
    function unsupported(message: string): never { throw new Fault('UNSUPPORTED_ACTION', message, field); }
    if (i && s.currency === 'transmute') unsupported('Transmute requires a white base.');
    const mod = (id: string) => requireMod(data, ids, id, field);
    const index = (id: string, display?: number) => {
      const n = mod(id).tiers.length;
      if (display && display > n) throw new Fault('INVALID_TIER', `Expected T1 through T${n}.`, field);
      return n - (display ?? n);
    };
    const prev = steps[i - 1];
    if ('remove' in s && !(prev?.currency === 'throwaway' && prev.throwaway.id === s.remove)) mod(s.remove);
    const constraint = 'constrain_to' in s && s.constrain_to ? { constrainTo: s.constrain_to } : {};
    const strength = 'tier' in s && s.tier ? { tier: s.tier } : {};
    const { currency } = s;
    switch (currency) {
      case 'greater-exalt': {
        const target = (t: z.infer<typeof draw>) => ({ modId: t.mod_id, minTierIndex: index(t.mod_id, t.tier_display) });
        return { currency, adds: [target(s.adds[0]), target(s.adds[1])], ...strength };
      }
      case 'alchemy':
        s.adds.forEach(mod);
        if (s.adds.length < 4 && i + 1 < steps.length) unsupported('Specify all four rolls before continuing.');
        return s;
      case 'throwaway': {
        const next = steps[i + 1];
        if (ids.has(s.throwaway.id) || (s.orb === 'regal' && s.constrain_to) ||
            next?.currency !== 'perfect-essence' || next.remove !== s.throwaway.id)
          unsupported('A throwaway must be consumed immediately by a perfect essence.');
        return { currency, orb: s.orb, throwaway: s.throwaway, ...strength, ...constraint };
      }
      case 'annul': return { currency, remove: s.remove, ...(s.omen && { omen: s.omen }) };
      case 'perfect-essence':
        if (mod(s.add).source !== 'perfect_essence') unsupported('Expected a perfect essence modifier.');
        return { currency, add: s.add, remove: s.remove, ...(s.omen && { omen: s.omen }) };
      case 'essence': {
        const m = mod(s.add);
        if (m.source !== 'essence') unsupported('Expected an essence modifier.');
        const essenceTier = index(s.add, s.tier_display);
        return { currency, add: s.add, essenceTier, essenceLevel: essenceLevelOf(m.tiers[essenceTier]!.name) };
      }
      case 'desecrate':
        mod(s.add);
        return { currency, add: s.add, ...constraint, ...(s.boss && { boss: s.boss }) };
      default: {
        const fields = { add: s.add, minTierIndex: index(s.add, s.tier_display), ...strength, ...constraint };
        if (currency === 'chaos') return { currency, ...fields, remove: s.remove, ...(s.omen && { omen: s.omen }) };
        return { currency, ...fields };
      }
    }
  });
}
