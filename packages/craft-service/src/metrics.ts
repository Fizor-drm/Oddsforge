import { z } from 'zod';
import type { PlanResult, PlanStep } from '../../engine/src/plan.ts';
import {
  DEFAULT_COST_CELLS, planCostCdf, planExpectedCost, stepCost, stepIsPriced,
  type CostCdfOptions, type Prices,
} from '../../optimizer/src/cost.ts';
import type { MarkovResult } from '../../optimizer/src/markovFromItem.ts';
import { Fault } from './contracts.ts';

const cost = z.number().nonnegative().nullable();
const probability = z.number().min(0).max(1);
const common = {
  expected_cost_ex: cost, converged: z.boolean(), search_complete: z.boolean(), warnings: z.array(z.string()),
};
const fixed = z.strictObject({
  ...common, strategy_model: z.literal('fixed_restart'), feasible: z.boolean(), bound: z.literal('exact').nullable(),
  success_probability_per_attempt: probability, expected_attempts: z.number().min(1).nullable(),
  budget_ex: z.number().nonnegative().optional(),
  probability_within_budget: z.strictObject({ lower: probability, upper: probability, exact: z.boolean() }).optional(),
  cost_percentiles_ex: z.strictObject({ p50: cost, p80: cost, p95: cost }).nullable(),
});
const adaptive = z.strictObject({
  ...common, strategy_model: z.literal('adaptive_mdp'), feasible: z.boolean().nullable(),
  bound: z.enum(['exact', 'lower', 'upper']).nullable(), stopped_early: z.boolean(), without_bones: z.boolean(),
  reason: z.string().optional(),
});
export const MetricsSchema = z.discriminatedUnion('strategy_model', [fixed, adaptive]);
export type Metrics = z.infer<typeof MetricsSchema>;

// stepIsPriced checks presence, not validity. Drop invalid entries before checking *and* charging,
// keeping the optimizer's per-essence fallback and explicit zero prices intact.
function validPrices(table: Record<string, number>) {
  return Object.fromEntries(Object.entries(table).filter(([, n]) => Number.isFinite(n) && n >= 0));
}

function distribution(prices: Prices, plan: PlanResult, steps: readonly PlanStep[], options: CostCdfOptions) {
  // Match the optimizer's six decimal places. Integer atoms avoid floor(0.3 / 0.1) = 2
  // in its exact sweep. Never round an incommensurable sheet into an exact one.
  const scale = 1_000_000;
  const ticks = (n: number) => Math.round(n * scale);
  const costs = steps.map(step => stepCost(prices, step));
  const scaled = (table: Record<string, number>) =>
    Object.fromEntries(Object.entries(table).map(([k, v]) => [k, ticks(v)]));
  const candidate = { currency: scaled(prices.currency), omens: scaled(prices.omens) };
  const integral = costs.every((n, i) => Number.isSafeInteger(ticks(n)) &&
    Math.abs(ticks(n) / scale - n) <= Number.EPSILON * n && stepCost(candidate, steps[i]!) === ticks(n));
  const sheet = integral ? candidate : prices;
  const cdf = (budget: number) => planCostCdf(sheet, plan, steps, budget, options);
  const within = (budget: number) => cdf(integral ? Math.min(Number.MAX_VALUE, budget * scale) : budget);

  // Only actual failure prefixes and the successful run can be charged. Search their
  // lattice up to the exact DP cap; withhold any quantile beyond it.
  const gcd = (a: number, b: number): number => b === 0 ? a : gcd(b, a % b);
  let total = 0, quantum = 0;
  if (integral) costs.forEach((n, i) => {
    total += ticks(n);
    if (plan.steps[i]!.prob < 1 || i === steps.length - 1) quantum = gcd(quantum, total);
  });
  const cache = new Map<number, number | null>();
  function percentile(target: number): number | null {
    if (!integral) return null;
    if (!quantum) return 0;
    const cap = Math.min(options.maxCells ?? DEFAULT_COST_CELLS, Math.floor(Number.MAX_SAFE_INTEGER / quantum));
    const reaches = (i: number) => {
      let p = cache.get(i);
      if (p === undefined) {
        const result = cdf(i * quantum);
        p = result.exact ? result.lower : null;
        cache.set(i, p);
      }
      return p !== null && p >= target;
    };
    let lo = total / quantum, hi = lo;
    if (hi > cap) return null;
    while (!reaches(hi)) {
      if (hi === cap) return null;
      lo = hi + 1;
      hi = Math.min(cap, 2 * hi);
    }
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (reaches(mid)) hi = mid;
      else lo = mid + 1;
    }
    return hi * quantum / scale;
  }
  return { within, percentile };
}

export function fixedRestartMetrics(
  prices: Prices, plan: PlanResult, steps: readonly PlanStep[], budgetEx?: number, options: CostCdfOptions = {},
): z.infer<typeof fixed> {
  if (budgetEx !== undefined && (!Number.isFinite(budgetEx) || budgetEx < 0)) {
    throw new Fault('UNSUPPORTED_ACTION', 'Expected a finite nonnegative budget.', 'budget_ex');
  }
  if (options.maxCells !== undefined && (!Number.isSafeInteger(options.maxCells) || options.maxCells < 1 || options.maxCells > DEFAULT_COST_CELLS)) {
    throw new Fault('UNSUPPORTED_ACTION', 'Invalid CDF cell limit.', 'maxCells');
  }
  if (steps.length !== plan.steps.length || plan.steps.some(({ currency, prob }, i) =>
    currency !== steps[i]?.currency || !(prob >= 0 && prob <= 1)) ||
    plan.steps.reduce((p, s) => p * s.prob, 1) !== plan.total) {
    throw new Fault('UNSUPPORTED_ACTION', 'Expected matching steps and probabilities.', 'steps');
  }
  const sheet = { currency: validPrices(prices.currency), omens: validPrices(prices.omens) };
  const priced = steps.every(step => stepIsPriced(sheet, step) && Number.isFinite(stepCost(sheet, step)));
  const warnings: string[] = priced ? [] : ['MISSING_PRICE'];
  const feasible = plan.total > 0;
  const expected = priced && feasible ? planExpectedCost(sheet, plan, steps).expected : null;
  const quoted = expected !== null && Number.isFinite(expected);
  if (expected !== null && !quoted) warnings.push('COST_OVERFLOW');
  const dist = quoted ? distribution(sheet, plan, steps, options) : null;
  const percentiles = dist ? { p50: dist.percentile(0.5), p80: dist.percentile(0.8), p95: dist.percentile(0.95) } : null;
  if (percentiles && Object.values(percentiles).includes(null)) warnings.push('COST_PERCENTILES_INEXACT');
  const within = budgetEx === undefined ? undefined : !feasible ? { lower: 0, upper: 0, exact: true } : dist?.within(budgetEx);
  return {
    strategy_model: 'fixed_restart', feasible, converged: true, search_complete: true, warnings,
    success_probability_per_attempt: plan.total, expected_attempts: Number.isFinite(1 / plan.total) ? 1 / plan.total : null,
    expected_cost_ex: quoted ? expected : null, bound: quoted ? 'exact' : null, cost_percentiles_ex: percentiles,
    ...(budgetEx !== undefined ? { budget_ex: budgetEx } : {}), ...(within ? { probability_within_budget: within } : {}),
  };
}

export function adaptiveMetrics(result: MarkovResult): z.infer<typeof adaptive> {
  // The solver's refusal sentinel says converged/exact even on timeout; it proves no infeasibility.
  const stopped = !!result.stoppedEarly;
  const converged = result.converged && !stopped && !result.withoutBones;
  const quoted = !stopped && result.feasible && Number.isFinite(result.expectedCost) && result.expectedCost >= 0;
  const warnings: string[] = [];
  if (stopped) warnings.push('SEARCH_TIMEOUT');
  else if (!converged) warnings.push('SOLVER_NOT_CONVERGED');
  if (result.withoutBones) warnings.push('WITHOUT_BONES');
  if (!stopped && result.feasible && !quoted) warnings.push('INVALID_COST');
  return {
    strategy_model: 'adaptive_mdp', expected_cost_ex: quoted ? result.expectedCost : null,
    bound: quoted ? result.bound : null, feasible: stopped ? null : result.feasible, converged,
    search_complete: converged && (!result.feasible || (quoted && result.bound === 'exact')),
    stopped_early: stopped, without_bones: !!result.withoutBones, warnings,
    ...(result.reason !== undefined ? { reason: result.reason } : {}),
  };
}
