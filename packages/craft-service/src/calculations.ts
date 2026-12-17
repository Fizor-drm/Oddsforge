import { z } from 'zod';
import { assumedWeightsFor } from '../../engine/src/assumedWeights.ts';
import { whiteItem } from '../../engine/src/item.ts';
import { evaluatePlan, type PlanResult, type PlanStep } from '../../engine/src/plan.ts';
import { runesFor, usesAssumedPool, withRunes } from '../../engine/src/runes.ts';
import type { ItemBase, ItemState } from '../../engine/src/types.ts';
import { currencyKey, pricesForBase, stepCost, stepIsPriced, stepOmenIds } from '../../optimizer/src/cost.ts';
import { pricedStepOf } from '../../optimizer/src/markovActions.ts';
import { boneRole, markovFromItem, type MarkovResult } from '../../optimizer/src/markovFromItem.ts';
import { resolveProblem } from '../../optimizer/src/markovProblem.ts';
import { optimizePareto, type TierTarget } from '../../optimizer/src/optimize.ts';
import { slotIndexGroups } from '../../optimizer/src/slots.ts';
import { Fault, type Context } from './contracts.ts';
import { adaptiveMetrics, fixedRestartMetrics } from './metrics.ts';
import { prepareOptimize } from './prepare.ts';
import { decodeSteps, encodeStep, stepSchema } from './steps.ts';
import { poolIds, resolveBase, targetSchema, validateTargets } from './targets.ts';

export const money = z.number().nonnegative();
export const limits = { quick: 2000, standard: 10000, deep: 60000 };
export const timing = z.object({
  effort: z.enum(['quick', 'standard', 'deep']).default('standard'),
  max_millis: z.int().positive().optional(),
});
export function duration(args: unknown) {
  const input = timing.parse(args);
  return Math.min(input.max_millis ?? Infinity, limits[input.effort]);
}
export const identity = { base: z.string().min(1).max(256), ilvl: z.int().min(1).max(100) };
const common = { ...timing.shape, budget_ex: money.optional(), base_cost_ex: money.default(0),
  runes: z.array(z.string()).max(6).default([]) };
export const goal = { ...common, targets: z.array(targetSchema).min(1).max(24),
  exclude_currencies: z.array(z.string().min(1).max(256)).max(512).default([]) };
export const planSchema = z.strictObject({ ...identity, ...goal, include_mdp: z.boolean().optional() });
export const evaluateSchema = z.strictObject({ ...identity, ...common, steps: z.array(stepSchema).min(1).max(64) });
type Goal = z.infer<typeof planSchema>;

export type Answer = {
  result: object; assumed_weights: boolean; search_complete: boolean; warnings: string[];
  feasible: boolean | null; converged: boolean | null; bound: 'exact' | 'upper' | 'lower' | null;
};
export type Progress = (partial: Answer) => void;
export function timeout(): never { throw new Fault('SEARCH_TIMEOUT', 'Increase the search budget.', 'max_millis'); }

function equipment({ data }: Context, input: { base: string; ilvl: number; runes: string[] }) {
  const raw = resolveBase(data, input.base);
  if (input.runes.some(id => !runesFor(raw).some(r => r.id === id)))
    throw new Fault('UNSUPPORTED_ACTION', 'Rune unavailable for this base.', 'runes');
  const base = withRunes(raw, input.runes);
  const weights = assumedWeightsFor(data, raw.id);
  const unknown = [...poolIds(base)].some(id => data.mods.get(id)?.tiers.some(t =>
    t.ilvl <= input.ilvl && t.weightSource?.startsWith('placeholder:')));
  return { base, unknown, assumed_weights: weights.poolAssumed || usesAssumedPool(input.runes) };
}

export function prepare(ctx: Context, input: Goal) {
  const { base, assumed_weights, unknown } = equipment(ctx, input);
  const named = validateTargets(ctx.data, base, input.ilvl, input.targets);
  const policy = { excluded: new Set(input.exclude_currencies) };
  const { tiers } = prepareOptimize(ctx.data, ctx.prices, base.id, input.ilvl, named, { runes: input.runes, policy });
  return { base, assumed_weights, unknown, named, tiers, policy };
}

function fixed(ctx: Context, base: ItemBase, ilvl: number, steps: readonly PlanStep[], budget?: number) {
  return fixedResult(ctx, base, evaluatePlan(ctx.data, base, steps, ilvl), steps, budget);
}

export function fixedResult(ctx: Context, base: ItemBase, plan: PlanResult, steps: readonly PlanStep[], budget?: number) {
  const prices = pricesForBase(ctx.prices, base);
  const metrics = fixedRestartMetrics(prices, plan, steps, budget);
  return { ...metrics, base_cost_included: false,
    steps: steps.map(s => encodeStep(ctx.data, s)),
    step_results: steps.map((s, i) => ({ probability: plan.steps[i]!.prob,
      price_ex: stepIsPriced(prices, s) ? stepCost(prices, s) : null,
      price_key: currencyKey(s), omens: stepOmenIds(s) })) };
}

export function evaluate(ctx: Context, input: z.infer<typeof evaluateSchema>): Answer {
  const { base, assumed_weights, unknown } = equipment(ctx, input);
  const steps = decodeSteps(ctx.data, base, input.steps);
  if (unknown) throw new Fault('UNKNOWN_WEIGHT', 'Pool contains unknown weights.', 'base');
  const result = fixed(ctx, base, input.ilvl, steps, input.budget_ex);
  const { feasible, bound, converged, warnings } = result;
  return { result: { ...result, base_cost_ex: input.base_cost_ex }, assumed_weights,
    feasible, bound, converged, warnings, search_complete: true };
}

export function solve(ctx: Context, state: ItemState, tiers: TierTarget[], policy: { excluded: Set<string> },
  restartCost: number, deadline: number, unknown = false) {
  if (Date.now() >= deadline) timeout();
  const options = { restartCost, policy, maxMillis: Math.max(1, deadline - Date.now()) };
  if (unknown) {
    const done = completedQuote(ctx, state, tiers, policy, restartCost);
    if (done) return done;
    throw new Fault('UNKNOWN_WEIGHT', 'Pool contains unknown weights.', 'base');
  }
  return reportPolicy(ctx, markovFromItem(ctx.data, ctx.prices, state, tiers, options), restartCost);
}

// resolveProblem checks the real goal predicate before constructing the transition lattice.
// Leave refusals to the full solve so they keep the optimizer's reason and feasibility.
export function completedQuote(ctx: Context, state: ItemState, tiers: TierTarget[],
  policy: { excluded: Set<string> }, restartCost: number) {
  if (state.rarity !== 'rare') return null;
  const bones = boneRole(ctx.data, ctx.prices, state, tiers, policy);
  const problem = resolveProblem(ctx.data, ctx.prices, state, tiers, { policy, restartCost }, bones,
    reason => ({ answer: { expectedCost: Infinity, feasible: false, converged: true, bound: 'exact',
      reason, nodes: [], edges: [], policy: new Map() } }));
  return 'answer' in problem && problem.answer.feasible ? reportPolicy(ctx, problem.answer, restartCost) : null;
}

function reportPolicy(ctx: Context, raw: MarkovResult, restartCost: number) {
  const metrics = adaptiveMetrics(raw);
  const action = raw.nodes[0]?.action;
  const next_action = !action || !metrics.search_complete ? null : action.currency === 'essence'
    ? { currency: action.currency, target: action.target, level: action.level,
        tier_display: ctx.data.mods.get(action.target)!.tiers.length - action.tierIndex }
    : action;
  const keys = new Set<string>();
  for (const node of raw.nodes) {
    if (!node.action || node.action.currency === 'restart') continue;
    const step = pricedStepOf(node.action);
    keys.add(currencyKey(step));
    for (const key of stepOmenIds(step)) keys.add(key);
  }
  return { ...metrics, next_action, restart_cost_ex: restartCost, policy_price_keys: [...keys],
    stoppedEarly: !!raw.stoppedEarly, withoutBones: !!raw.withoutBones };
}

export function plan(ctx: Context, input: Goal, deadline: number, progress?: Progress): Answer {
  const { base, tiers, policy, assumed_weights, unknown } = prepare(ctx, input);
  if (unknown) throw new Fault('UNKNOWN_WEIGHT', 'Pool contains unknown weights.', 'base');
  // A single regular essence needs a magic opener. An automatic twin alone has no such opener.
  const fixedTargets = slotIndexGroups(tiers).length === 1 ? tiers.filter(t => !t.essenceTwin) : tiers;
  const reserve = Math.min(400, Math.max(0, (deadline - Date.now()) * 0.25));
  const found = optimizePareto(ctx.data, ctx.prices, base, fixedTargets, {
    level: input.ilvl, policy, deadline: deadline - reserve,
  });
  const frontier: ReturnType<typeof fixed>[] = [];
  const include = input.include_mdp ?? input.effort === 'deep';
  function answer(incomplete: boolean, mdp?: ReturnType<typeof solve>): Answer {
    const warnings = new Set(frontier.flatMap(p => p.warnings));
    // A worker deadline can interrupt the solver before it returns its own timeout sentinel.
    const interrupted = include && !mdp && incomplete;
    const pending = interrupted ? {
      strategy_model: 'adaptive_mdp', expected_cost_ex: null, bound: null, feasible: null,
      converged: false, stoppedEarly: true, withoutBones: false, stopped_early: true,
      without_bones: false, search_complete: false, warnings: ['SEARCH_TRUNCATED'],
      next_action: null, restart_cost_ex: input.base_cost_ex, policy_price_keys: [],
    } : null;
    if (incomplete) warnings.add('SEARCH_TRUNCATED');
    if (!frontier.length) warnings.add('NO_FIXED_PLAN');
    for (const w of mdp?.warnings ?? []) warnings.add(w);
    return { assumed_weights, search_complete: !incomplete && (mdp?.search_complete ?? true),
      warnings: [...warnings], bound: mdp?.bound ?? null, converged: mdp?.converged ?? pending?.converged ?? null,
      feasible: mdp ? mdp.feasible : frontier.length ? true : null,
      result: { base_cost_ex: input.base_cost_ex, base_cost_included: false,
        frontier: frontier.slice(), plans_evaluated: found.plansEvaluated, mdp: mdp ?? pending } };
  }
  for (const p of found.frontier) {
    if (Date.now() >= deadline) break;
    frontier.push(fixed(ctx, base, input.ilvl, p.steps, input.budget_ex));
    if (progress && frontier.length < found.frontier.length) progress(answer(true));
  }
  const truncated = !!found.truncated || frontier.length < found.frontier.length;
  if (!frontier.length && truncated) timeout();
  if (!include) return answer(truncated);
  if (frontier.length) progress?.(answer(true));
  if (Date.now() >= deadline && frontier.length) return answer(true);
  const mdp = solve(ctx, whiteItem(base, input.ilvl), tiers, policy, input.base_cost_ex, deadline);
  if (!frontier.length && mdp.stoppedEarly) timeout();
  return answer(truncated, mdp);
}
