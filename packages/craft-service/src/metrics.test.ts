import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { PlanResult, PlanStep } from '../../engine/src/plan.ts';
import type { MarkovResult } from '../../optimizer/src/markovFromItem.ts';
import { adaptiveMetrics, fixedRestartMetrics, MetricsSchema } from './metrics.ts';

const step: PlanStep = { currency: 'exalt', add: 'X' };
const prices = { currency: { exalt: 10 }, omens: {} };
const plan = (...probs: number[]): PlanResult => ({
  steps: probs.map(prob => ({ currency: 'exalt', target: 'X', prob })),
  total: probs.reduce((a, b) => a * b, 1),
});

describe('fixed restart', () => {
  it('separates attempt odds, mean, budget and inverse CDF (§4.2)', () => {
    const m = fixedRestartMetrics(prices, plan(0.1), [step], 50);
    expect(m).toMatchObject({
      strategy_model: 'fixed_restart', success_probability_per_attempt: 0.1, expected_attempts: 10,
      expected_cost_ex: 100, budget_ex: 50, bound: 'exact', warnings: [],
      cost_percentiles_ex: { p50: 70, p80: 160, p95: 290 },
    });
    expect(m.probability_within_budget?.lower).toBeCloseTo(0.40951, 10);
    expect(MetricsSchema.parse(JSON.parse(JSON.stringify(m)))).toEqual(m);
  });

  it('charges only reached steps and keeps decimal jumps at the correct budget', () => {
    const sheet = { currency: { exalt: 0.1, augment: 0.2 }, omens: {} };
    const result: PlanResult = { steps: [...plan(0.5).steps, { currency: 'augment', target: 'Y', prob: 1 }], total: 0.5 };
    const m = fixedRestartMetrics(sheet, result, [step, { currency: 'augment', add: 'Y' }], 0.3);
    expect(m.expected_cost_ex).toBeCloseTo(0.4);
    expect(m.probability_within_budget).toEqual({ lower: 0.5, upper: 0.5, exact: true });
    expect(m.cost_percentiles_ex).toEqual({ p50: 0.3, p80: 0.5, p95: 0.7 });
  });

  it('retains CDF bounds but does not label uncertain percentiles as exact', () => {
    const m = fixedRestartMetrics(prices, plan(0.5), [step], 35, { maxCells: 3 });
    expect(m.cost_percentiles_ex).toEqual({ p50: 10, p80: 30, p95: null });
    expect(m.warnings).toContain('COST_PERCENTILES_INEXACT');
    expect(m.probability_within_budget?.exact).toBe(false);
    expect(m.probability_within_budget!.lower).toBeLessThanOrEqual(0.875);
    expect(m.probability_within_budget!.upper).toBeGreaterThanOrEqual(0.875);
    const odd = fixedRestartMetrics({ currency: { exalt: Math.PI }, omens: {} }, plan(0.5), [step], 10, { maxCells: 10 });
    expect(odd.probability_within_budget?.exact).toBe(false);
    expect(odd.cost_percentiles_ex).toEqual({ p50: null, p80: null, p95: null });
  });

  it('distinguishes zero budget, no budget, zero success and a free completion', () => {
    expect(fixedRestartMetrics(prices, plan(1), [step])).not.toHaveProperty('budget_ex');
    expect(fixedRestartMetrics(prices, plan(1), [step], 0)).toMatchObject({
      budget_ex: 0, expected_attempts: 1, probability_within_budget: { upper: 0 },
    });
    expect(fixedRestartMetrics(prices, plan(0), [step], 50)).toMatchObject({
      feasible: false, expected_attempts: null, expected_cost_ex: null, probability_within_budget: { upper: 0 },
    });
    expect(fixedRestartMetrics({ currency: { exalt: 0 }, omens: {} }, plan(0.5), [step], 0)).toMatchObject({
      expected_cost_ex: 0, probability_within_budget: { lower: 1 }, cost_percentiles_ex: { p95: 0 },
    });
    expect(fixedRestartMetrics(prices, plan(), []).expected_cost_ex).toBe(0);
  });

  it('does not quote missing, negative or non-finite prices even when the other component is positive', () => {
    for (const omens of [{}, ...[-1, NaN, Infinity].map(n => ({ OmenofSinistralExaltation: n }))]) {
      const m = fixedRestartMetrics({ ...prices, omens }, plan(0.5), [{ ...step, constrainTo: 'prefix' }], 100);
      expect(m).toMatchObject({ warnings: ['MISSING_PRICE'], success_probability_per_attempt: 0.5, expected_cost_ex: null });
      expect(m).not.toHaveProperty('probability_within_budget');
    }
    expect(fixedRestartMetrics({ currency: {}, omens: {} }, plan(1), [step]).expected_cost_ex).toBeNull();
  });

  it('rejects invalid budgets, mismatched plans, and invalid probabilities', () => {
    expect(() => fixedRestartMetrics(prices, plan(1), [step], -1)).toThrow();
    expect(() => fixedRestartMetrics(prices, plan(1), [])).toThrow();
    expect(() => fixedRestartMetrics(prices, plan(NaN), [step])).toThrow();
  });
});

const solved: MarkovResult = {
  feasible: true, expectedCost: 100, bound: 'exact', converged: true, nodes: [], edges: [], policy: new Map(),
};
describe('adaptive MDP', () => {
  it.each(['lower', 'upper'] as const)('preserves the solver’s %s bound without restart metrics', bound => {
    const m = adaptiveMetrics({ ...solved, bound, converged: false });
    expect(m).toMatchObject({ bound, search_complete: false, warnings: ['SOLVER_NOT_CONVERGED'], expected_cost_ex: 100 });
    expect(m).not.toHaveProperty('expected_attempts');
    expect(MetricsSchema.safeParse({ ...m, cost_percentiles_ex: null }).success).toBe(false);
  });

  it('distinguishes refusal, timeout, bone-free fallback and exact completion', () => {
    const failed = { ...solved, feasible: false, expectedCost: Infinity };
    expect(adaptiveMetrics(failed)).toMatchObject({ feasible: false, expected_cost_ex: null, search_complete: true });
    const timeout = adaptiveMetrics({ ...failed, stoppedEarly: true });
    expect(timeout).toMatchObject({
      feasible: null, bound: null, converged: false, search_complete: false, warnings: ['SEARCH_TIMEOUT'],
    });
    expect(MetricsSchema.parse(JSON.parse(JSON.stringify(timeout)))).toEqual(timeout);
    expect(adaptiveMetrics({ ...solved, bound: 'upper', converged: false, withoutBones: true })).toMatchObject({
      bound: 'upper', without_bones: true, search_complete: false, warnings: expect.arrayContaining(['WITHOUT_BONES']),
    });
    expect(adaptiveMetrics({ ...solved, expectedCost: 0 })).toMatchObject({ expected_cost_ex: 0, search_complete: true });
    expect(z.toJSONSchema(MetricsSchema)).toBeDefined();
  });
});
