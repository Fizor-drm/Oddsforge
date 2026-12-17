import { z } from 'zod';
import { whiteItem } from '../../engine/src/item.ts';
import { completedQuote, goal, identity, money, prepare, solve, timeout, type Answer, type Progress } from './calculations.ts';
import { asFault, Fault, type Context } from './contracts.ts';
import { heldState, heldTargets, itemSchema } from './fromItem.ts';
import { parseSchema } from './parse.ts';

const listing = { id: z.string().trim().min(1).max(256), price_ex: money };
const candidate = z.union([
  z.strictObject({ ...listing, item: itemSchema }),
  z.strictObject({ ...listing, ...parseSchema.shape }),
]);
export const buySchema = z.strictObject({ ...identity, ...goal, candidates: z.array(candidate).min(1) });
type Input = z.infer<typeof buySchema>;
type Quote = ReturnType<typeof solve>;
type Cost = Pick<Quote, 'bound' | 'search_complete' | 'expected_cost_ex' | 'restart_cost_ex' | 'converged' | 'feasible'>;
function exact(q: Cost | null) {
  return q?.feasible && q.search_complete && q.converged && q.bound === 'exact' ? q.expected_cost_ex : null;
}
function whiteTotal(white: Cost | null) {
  const cost = exact(white);
  return white && cost !== null ? cost + white.restart_cost_ex : null;
}

// Only a settled quote can participate in subtraction. Keep one-sided costs on the solver
// record even when neither the ceiling nor the cheaper choice can be stated exactly.
export function comparePurchase(white: Cost | null, finish: Cost | null, price: number, budget?: number) {
  const craft = whiteTotal(white), rest = exact(finish);
  const total = rest === null ? null : price + rest;
  const ceiling = craft === null || rest === null ? null : craft - rest;
  const decision = ceiling === null ? 'indeterminate' : ceiling < 0 ? 'craft_cheaper_even_if_free'
    : price < ceiling ? 'buy_cheaper' : price > ceiling ? 'craft_cheaper' : 'equal';
  return { decision, craft_total_ex: craft, expected_finish_cost_ex: rest,
    expected_total_ex: total, max_purchase_price_ex: ceiling,
    ...(budget === undefined ? {} : { within_expected_budget: total === null ? null : total <= budget }) };
}

export function buyVsCraft(ctx: Context, input: Input, deadline: number, progress?: Progress): Answer {
  const { candidates, base_cost_ex, budget_ex, ilvl } = input;
  if (new Set(candidates.map(c => c.id)).size !== candidates.length)
    throw new Fault('UNSUPPORTED_ACTION', 'Use distinct candidate IDs.', 'candidates');
  const prepared = prepare(ctx, input);
  const { base, assumed_weights, tiers, policy, unknown } = prepared;
  const white = whiteItem(base, ilvl);
  const states = candidates.map(c => {
    try {
      const state = heldState(ctx, c, base, ilvl);
      const done = completedQuote(ctx, state, heldTargets(ctx, state, prepared), policy, base_cost_ex);
      return { state, done };
    } catch (e) { return { error: asFault(e).detail }; }
  });
  const warnings = new Set<string>();
  let remaining = states.filter(s => s.state && !s.done).length + 1;
  // Share one clock. A hard node should leave time to quote the other listings.
  function quote(state: typeof white, fromWhite: boolean) {
    const now = Date.now();
    const until = now + Math.floor((deadline - now) / remaining--);
    try {
      const value = solve(ctx, state, fromWhite ? tiers : heldTargets(ctx, state, prepared),
        policy, base_cost_ex, until, unknown);
      for (const warning of value.warnings) warnings.add(warning);
      if (value.feasible === false) {
        if (!Object.keys(ctx.prices.currency).length)
          throw new Fault('MISSING_PRICE', 'No usable currency prices.', 'prices');
        warnings.add('NO_PRICED_POLICY');
      }
      return { value };
    } catch (e) {
      const error = asFault(e).detail;
      warnings.add(error.code);
      return { error };
    }
  }
  const rows = candidates.map(({ id, price_ex }, i) => {
    const error = states[i]!.error;
    if (error) warnings.add(error.code);
    const finish = states[i]!.done ?? null;
    return { id, price_ex, error: error ?? null, finish, pending: !error && !finish };
  });
  function answer(partial: boolean, baseline?: ReturnType<typeof quote>): Answer {
    const start = baseline?.value ?? null;
    const complete = !partial && !!start?.search_complete &&
      rows.every(r => r.error ? !r.error.retryable : r.finish?.search_complete);
    const results = rows.map(({ id, price_ex, error, finish, pending }) => ({
      id, price_ex, finish, error, pending,
      ...comparePurchase(start, finish, price_ex, budget_ex),
    }));
    const craft_total_ex = whiteTotal(start);
    return { assumed_weights, search_complete: complete, feasible: start?.feasible ?? null,
      bound: start?.bound ?? null, converged: start?.converged ?? null,
      warnings: [...warnings, ...(partial ? ['SEARCH_TRUNCATED'] : [])],
      result: { base_cost_ex, white_mdp: start, white_error: baseline?.error ?? null, white_pending: !baseline, craft_total_ex,
        ...(budget_ex === undefined ? {} : { budget_ex,
          craft_within_expected_budget: craft_total_ex === null ? null : craft_total_ex <= budget_ex }),
        candidates: results } };
  }
  let hasResult = rows.some(r => !r.pending);
  if (hasResult) progress?.(answer(true));
  const baseline = quote(white, true);
  if (baseline.value && !baseline.value.stoppedEarly) hasResult = true;
  let lastSent = 0;
  for (const [i, entry] of states.entries()) {
    if (!entry.state || entry.done) continue;
    if (hasResult && progress && Date.now() - lastSent >= 100) {
      progress(answer(true, baseline));
      lastSent = Date.now();
    }
    if (Date.now() >= deadline) return hasResult ? answer(true, baseline) : timeout();
    const row = rows[i]!;
    const solved = quote(entry.state, false);
    row.finish = solved.value ?? null;
    row.error = solved.error ?? null;
    row.pending = false;
    if (!solved.value?.stoppedEarly && !solved.error?.retryable) hasResult = true;
  }
  if (!hasResult) timeout();
  return answer(false, baseline);
}
