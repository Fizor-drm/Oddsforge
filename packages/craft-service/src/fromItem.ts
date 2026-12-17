import { z } from 'zod';
import { whiteItem } from '../../engine/src/item.ts';
import { isEssenceMod } from '../../engine/src/probability.ts';
import type { ItemState, PlacedMod } from '../../engine/src/types.ts';
import { goal, identity, money, prepare, solve, timeout, type Answer, type Progress } from './calculations.ts';
import { Fault, type Context } from './contracts.ts';
import { parse, parseSchema } from './parse.ts';
import { resolveBase, targetSchema, validateTargets } from './targets.ts';

const held = targetSchema.omit({ slot: true }).required().extend({
  fractured: z.boolean().optional(), desecrated: z.boolean().optional(),
});
export const itemSchema = z.strictObject({ ...identity, rarity: z.enum(['normal', 'magic', 'rare']),
  mods: z.array(held).max(12), corrupted: z.boolean().default(false) });
export const itemFields = { item_text: parseSchema.shape.item_text.optional(), item: itemSchema.optional() };
export const fromItemSchema = z.strictObject({ ...goal, ...itemFields,
  buy_price_ex: money.optional(), sell_price_ex: money.optional(), white_base_cost_ex: money.optional(),
});
type Input = z.infer<typeof fromItemSchema>;
type Decision = 'completed' | 'continue' | 'restart_cheaper' | 'buy_cheaper' |
  'over_budget' | 'infeasible' | 'indeterminate';

function resolveItem(ctx: Context, input: Pick<Input, 'item' | 'item_text'>): z.infer<typeof itemSchema> {
  if (!!input.item === !!input.item_text)
    throw new Fault('UNRESOLVED_ITEM', 'Supply exactly one item or item_text.', 'item');
  if (input.item) return input.item;
  const p = parse(ctx, { item_text: input.item_text! });
  if (!p.can_finish_exactly && !(p.rarity === 'normal' && p.ilvl && !p.explicit.length &&
      !p.unresolved.length && !p.unresolved_mods.length && !p.flags.length && !p.corrupted))
    throw new Fault('UNRESOLVED_ITEM', 'Resolve every explicit modifier and item flag first.', 'item_text',
      [{ action: 'craft_parse_item', ambiguous: p.ambiguous, unresolved: p.unresolved }]);
  return itemSchema.parse({ base: p.base_id, ilvl: p.ilvl, rarity: p.rarity,
    mods: p.explicit.map(({ mod_id, tier_display, fractured, desecrated }) =>
      ({ mod_id, tier_display, fractured, desecrated })) });
}

function stateFor(ctx: Context, base: ItemState['base'], item: z.infer<typeof itemSchema>): ItemState {
  const prefixes: PlacedMod[] = [], suffixes: PlacedMod[] = [];
  const invalid = () => new Fault('UNRESOLVED_ITEM', 'Inconsistent or unmodifiable item.', 'item');
  if (item.corrupted || (item.rarity === 'normal' && item.mods.length)) throw invalid();
  const placed = item.mods.length ? validateTargets(ctx.data, base, item.ilvl, item.mods) : [];
  for (const [i, t] of placed.entries()) {
    const m = ctx.data.mods.get(t.modId)!;
    const flags = item.mods[i]!;
    (m.type === 'prefix' ? prefixes : suffixes).push({ modId: m.id, tierName: m.tiers[t.minTierIndex!]!.name,
      fractured: !!flags.fractured, desecrated: !!flags.desecrated || m.source === 'desecrated' });
  }
  const carved = [...prefixes, ...suffixes].filter(m => m.desecrated);
  if (carved.length > 1 || (item.rarity === 'magic' && (prefixes.length > 1 || suffixes.length > 1))) throw invalid();
  return { base, level: item.ilvl, rarity: item.rarity, prefixes, suffixes, desecrated: !!carved.length };
}

export function heldState(ctx: Context, input: Pick<Input, 'item' | 'item_text'>, base: ItemState['base'], level: number) {
  const item = resolveItem(ctx, input);
  if (resolveBase(ctx.data, item.base).id !== base.id || item.ilvl !== level)
    throw new Fault('UNRESOLVED_ITEM', 'Item base and ilvl must match the comparison.', 'item',
      [{ action: 'match_goal', base: base.id, ilvl: level }]);
  return stateFor(ctx, base, item);
}

export function heldTargets(ctx: Context, state: ItemState, prepared: ReturnType<typeof prepare>) {
  const crafted = [...state.prefixes, ...state.suffixes].some(m => isEssenceMod(ctx.data.mods.get(m.modId)!));
  return state.rarity === 'rare' || crafted ? prepared.named : prepared.tiers;
}

export function fromItem(ctx: Context, input: Input, deadline: number, progress?: Progress): Answer {
  const item = resolveItem(ctx, input);
  const prepared = prepare(ctx, { ...input, ...item });
  const { base, assumed_weights, unknown, tiers, policy } = prepared;
  const state = stateFor(ctx, base, item);
  const current = solve(ctx, state, heldTargets(ctx, state, prepared),
    policy, input.base_cost_ex, deadline, unknown);
  if (current.stoppedEarly) timeout();
  const whiteCost = input.white_base_cost_ex ?? input.base_cost_ex;
  const { buy_price_ex: buy, sell_price_ex: sell, budget_ex: budget } = input;
  function answer(decision: Decision, warnings: string[] = [], white?: typeof current, comparison?: object): Answer {
    const { bound, feasible, converged } = current;
    const complete = current.search_complete && (white?.search_complete ?? true) && !warnings.includes('SEARCH_TRUNCATED');
    return { assumed_weights, bound, feasible, converged, search_complete: complete,
      warnings: [...new Set([...warnings, ...current.warnings, ...(white?.warnings ?? [])])],
      result: { ...current, decision, base_cost_ex: input.base_cost_ex, white_base_cost_ex: whiteCost,
        white_mdp: white ?? null, comparison: comparison ?? null } };
  }
  const cost = current.expected_cost_ex;
  if (!current.feasible) {
    // A model refusal or an absent quote is not proof that the item is impossible.
    const impossible = /fractured|no legal item|already Rare, so no route/.test(current.reason ?? '');
    return impossible ? answer('infeasible') : answer('indeterminate', ['NO_PRICED_POLICY']);
  }
  if (!current.search_complete || cost === null) return answer('indeterminate');
  if (cost === 0 && !current.next_action) return answer('completed');
  if (buy === undefined || sell === undefined)
    return answer(budget !== undefined && cost > budget ? 'over_budget' : 'indeterminate', ['MISSING_COMPARISON_PRICES']);

  const partial = answer('indeterminate', ['SEARCH_TRUNCATED']);
  progress?.(partial);
  if (Date.now() >= deadline) return partial;
  const white = solve(ctx, whiteItem(base, item.ilvl), tiers, policy, whiteCost, deadline);
  if (!white.search_complete || white.expected_cost_ex === null) return answer('indeterminate', [], white);
  const restart = white.expected_cost_ex + whiteCost - sell;
  const purchase = buy - sell;
  const best = Math.min(cost, restart, purchase);
  const decision = budget !== undefined && best > budget ? 'over_budget'
    : best === cost ? 'continue' : best === restart ? 'restart_cheaper' : 'buy_cheaper';
  return answer(decision, [], white, { continue_ex: cost, restart_net_ex: restart, buy_net_ex: purchase });
}
