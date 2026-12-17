import { z } from 'zod';
import { evaluatePlanFrom } from '../../engine/src/plan.ts';
import { alternativesFromItem, alternativesFromWhite, frontierOf,
  type Alternative, type AlternativesOptions, type SlotChange } from '../../optimizer/src/alternatives.ts';
import type { TierTarget } from '../../optimizer/src/optimize.ts';
import { slotIndexGroups } from '../../optimizer/src/slots.ts';
import { fixedResult, goal, identity, money, prepare, timeout, type Answer, type Progress } from './calculations.ts';
import { Fault, type Context } from './contracts.ts';
import { heldState, itemFields } from './fromItem.ts';
import { prepareOptimize } from './prepare.ts';
import { targetSchema } from './targets.ts';

export const alternativesSchema = z.strictObject({ ...identity, ...goal, ...itemFields, budget_ex: money,
  targets: z.array(targetSchema.extend({ pinned: z.boolean().default(false) })).min(1).max(24) });
type Input = z.infer<typeof alternativesSchema>;

export function alternatives(ctx: Context, input: Input, deadline: number, progress?: Progress): Answer {
  const { base, assumed_weights, named, policy, unknown } = prepare(ctx, input);
  const { budget_ex, ilvl, base_cost_ex, runes } = input;
  const state = input.item || input.item_text ? heldState(ctx, input, base, ilvl) : undefined;
  // optimizeFromItem refuses a white base. It has the same empty start as alternativesFromWhite.
  const fromHeld = state && state.rarity !== 'normal' ? state : undefined;
  const held = new Map(state ? [...state.prefixes, ...state.suffixes].map(m => [m.modId, m]) : []);
  const groups = slotIndexGroups(named);
  const locked = new Set(groups.filter(g => g.some(i => input.targets[i]!.pinned ||
    held.get(named[i]!.modId)?.fractured)).flat());
  const desired = named.map((t, i) => ({ ...t, pinned: locked.has(i) }));
  const byId = new Map(desired.map(t => [t.modId, t]));
  const display = (id: string, index = 0) => ctx.data.mods.get(id)!.tiers.length - index;
  const meets = (t: TierTarget) => {
    const mod = held.get(t.modId);
    return mod && ctx.data.mods.get(t.modId)!.tiers.findIndex(r => r.name === mod.tierName) >= (t.minTierIndex ?? 0);
  };
  // A completed item requires no search. Even a regular essence already on a Rare can
  // be kept, though the fixed planner refuses it as the target of a new application.
  const satisfied = groups.map(g => g.find(i => meets(named[i]!)));
  if (fromHeld && held.size === groups.length && satisfied.every(i => i !== undefined)) {
    const metrics = fixedResult(ctx, base, evaluatePlanFrom(ctx.data, fromHeld, []), [], budget_ex);
    const changes = satisfied.map((i, slot) => {
      const t = named[i]!;
      return change({ kind: 'kept', modId: t.modId, minTierIndex: t.minTierIndex ?? 0 }, slot);
    });
    return { assumed_weights, bound: metrics.bound, converged: metrics.converged, feasible: metrics.feasible,
      search_complete: true, warnings: metrics.warnings, result: { nodes_evaluated: 0, base_cost_ex,
        base_cost_included: false, budget_ex, held_below_tier: [], restart_to: 'held_item',
        frontier: [{ ...metrics, original: true, changes, closeness: { dropped: 0, swapped: 0, value_retained: 1 } }] } };
  }
  if (unknown) throw new Fault('UNKNOWN_WEIGHT', 'Pool contains unknown weights.', 'base');

  // Preserve the user's slots as the lattice. A twin satisfies a threshold, but lowering
  // the essence level independently would silently relax the rolled modifier's threshold.
  const warnings = new Set<string>();
  const below = new Set<string>();
  const prepareTargets = (targets: readonly TierTarget[]) => {
    for (const t of targets) {
      if (held.has(t.modId) && !meets(t)) {
        below.add(t.modId);
        return [];
      }
    }
    const { tiers } = prepareOptimize(ctx.data, ctx.prices, base.id, ilvl, targets, { runes, policy });
    if (fromHeld) {
      if (fromHeld.rarity === 'magic' && tiers.some(t => t.essenceTwin))
        warnings.add('HELD_ESSENCE_ALTERNATIVES_UNSUPPORTED');
      return targets;
    }
    return targets.length === 1 ? targets : tiers;
  };

  function change(s: SlotChange, i: number) {
    const id = s.kind === 'kept' ? s.modId : s.from;
    const requested = byId.get(id)!;
    const from = { mod_id: id, tier_display: display(id, requested.minTierIndex) };
    const slot = { slot_index: i, slot: requested.slot ?? null, pinned: requested.pinned, from };
    if (s.kind === 'dropped') return { ...slot, kind: s.kind, to: null };
    const to = { mod_id: s.modId, tier_display: display(s.modId, s.minTierIndex) };
    if (s.kind === 'swapped') return { ...slot, kind: s.kind, to };
    const tiers_lowered = to.tier_display - from.tier_display;
    return { ...slot, kind: tiers_lowered ? 'tier_relaxed' : 'kept', to, tiers_lowered };
  }
  const original = (a: Alternative) => a.slots.every(s =>
    s.kind === 'kept' && s.minTierIndex === byId.get(s.modId)?.minTierIndex);
  const quotes = new Map<Alternative, ReturnType<typeof fixedResult>>();
  function row(a: Alternative, complete: boolean) {
    let metrics = quotes.get(a);
    if (!metrics) {
      metrics = fixedResult(ctx, base, a.plan.result, a.plan.steps, budget_ex);
      quotes.set(a, metrics);
    }
    const { dropped, swapped, valueRetained } = a.closeness;
    return { ...metrics, search_complete: complete, original: original(a), changes: a.slots.map(change),
      closeness: { dropped, swapped, value_retained: valueRetained } };
  }

  let root: Alternative | undefined;
  let frontier: Alternative[] = [];
  let nodes = 0;
  function answer(complete: boolean): Answer {
    const reason = below.size ? 'HELD_TIER_TOO_LOW' : 'NO_FIXED_PLAN';
    const first = root ? row(root, complete) : {
      original: true, strategy_model: 'fixed_restart', changes: [], expected_cost_ex: null,
      probability_within_budget: null, success_probability_per_attempt: null, expected_attempts: null,
      cost_percentiles_ex: null, feasible: null, bound: null, converged: null, search_complete: false,
      warnings: [reason], closeness: { dropped: 0, swapped: 0, value_retained: 1 },
    };
    const rows = [first, ...frontier.filter(a => !original(a) && (!root || a.inBudget > root.inBudget + 1e-12))
      .map(a => row(a, complete))];
    const notices = new Set([...warnings, ...rows.flatMap(r => r.warnings)]);
    if (!complete) notices.add('SEARCH_TRUNCATED');
    if (below.size) notices.add('HELD_TIER_TOO_LOW');
    return { assumed_weights, bound: first.bound, converged: first.converged, feasible: first.feasible,
      search_complete: complete, warnings: [...notices], result: { frontier: rows, nodes_evaluated: nodes,
        base_cost_ex, base_cost_included: false, budget_ex, held_below_tier: [...below],
        restart_to: fromHeld ? 'held_item' : 'white' } };
  }

  let lastSent = 0;
  const opts: AlternativesOptions = {
    level: ilvl, policy, prepareTargets, deadline: deadline - Math.min(150, (deadline - Date.now()) / 5),
    onProgress: () => { nodes++; },
    onCandidate: a => {
      if (original(a) && (!root || a.inBudget > root.inBudget ||
          (a.inBudget === root.inBudget && a.plan.cost.expected < root.plan.cost.expected))) root = a;
      frontier = frontierOf([...frontier, a]);
      if (progress && Date.now() - lastSent >= 200) {
        progress(answer(false));
        lastSent = Date.now();
      }
    },
  };
  const result = fromHeld
    ? alternativesFromItem(ctx.data, ctx.prices, fromHeld, desired, budget_ex, opts)
    : alternativesFromWhite(ctx.data, ctx.prices, base, desired, budget_ex, opts);
  frontier = [...result.frontier];
  if (!frontier.length && result.truncated && !below.size) timeout();
  if (!frontier.length && !Object.keys(ctx.prices.currency).length && !below.size)
    throw new Fault('MISSING_PRICE', 'No usable currency prices.', 'prices');
  return answer(!result.truncated);
}
