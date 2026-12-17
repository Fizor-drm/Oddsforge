import type { z } from 'zod';
import type { PricesFile } from '../../optimizer/src/cost.ts';
import { asFault, Fault, readResultSchema, type Context, type Sync } from './contracts.ts';
import { freshness, snapshot, type Overrides } from './snapshot.ts';
import { priceSheet, pricesSchema } from './prices.ts';
import { search, searchSchema, pool, poolSchema } from './catalog.ts';
import { parse, parseSchema } from './parse.ts';
import { duration, plan, planSchema, evaluate, evaluateSchema, type Answer, type Progress } from './calculations.ts';
import { fromItem, fromItemSchema } from './fromItem.ts';
import { alternatives, alternativesSchema } from './alternatives.ts';
import { buySchema, buyVsCraft } from './buyVsCraft.ts';

export type Response = z.infer<typeof readResultSchema>;
export const computations = { craft_plan: planSchema, craft_evaluate: evaluateSchema, craft_from_item: fromItemSchema,
  craft_alternatives: alternativesSchema, craft_buy_vs_craft: buySchema };
export const schemas = { craft_search: searchSchema, craft_mod_pool: poolSchema,
  craft_prices: pricesSchema, craft_parse_item: parseSchema, ...computations };

export function createService(source: Omit<Context, 'prices'>, file: PricesFile, sync: Sync | null = null) {
  const { data, essences } = source;
  const original = snapshot(data.patch, file);
  return (name: string, args: unknown, now: Date, options: {
    deadline?: number; progress?: (partial: Response) => void; failure?: Fault;
  } = {}): Response => {
    let sheet = original;
    const common = () => ({ ...sheet.provenance, upstream_sync: sync, engine_version: '1.2.0', executed_at: now.toISOString(),
      bound: null, converged: null, feasible: null, warnings: freshness(sheet, now) });
    function read<T>(schema: z.ZodType<T>, handler: (ctx: Context, input: T) => { assumed_weights: boolean; missing?: string[] },
      overrides?: (input: T) => Overrides | undefined) {
      const input = schema.parse(args);
      const changes = overrides?.(input);
      if (changes) {
        const { currency, omens, bones, meta } = original.prices;
        sheet = snapshot(data.patch, { ...meta, prices: currency, omens, bones }, changes);
      }
      const result = handler({ data, essences, prices: sheet.prices }, input);
      const info = common();
      if (result.missing?.length) info.warnings.push('MISSING_PRICE');
      return readResultSchema.parse({ ...info, ok: true, input, result,
        assumed_weights: result.assumed_weights, search_complete: true });
    }
    function calculate<T>(schema: z.ZodType<T>, run: (ctx: Context, input: T, deadline: number, progress?: Progress) => Answer) {
      const input = schema.parse(args);
      const info = common();
      const finish = (a: Answer) => readResultSchema.parse({ ...info, ...a, ok: true, input,
        warnings: [...new Set([...info.warnings, ...a.warnings])] });
      const deadline = options.deadline ?? Date.now() + duration(input);
      let partial: Response | undefined;
      try {
        return finish(run({ data, essences, prices: sheet.prices }, input, deadline, a => {
          partial = finish(a);
          options.progress?.(partial);
        }));
      } catch (error) {
        if (!partial) throw error;
        return { ...partial, search_complete: false, warnings: [...partial.warnings, asFault(error).detail.code] };
      }
    }
    try {
      if (options.failure) throw options.failure;
      switch (name) {
        case 'craft_alternatives': return calculate(alternativesSchema, alternatives);
        case 'craft_buy_vs_craft': return calculate(buySchema, buyVsCraft);
        case 'craft_plan': return calculate(planSchema, plan);
        case 'craft_evaluate': return calculate(evaluateSchema, evaluate);
        case 'craft_from_item': return calculate(fromItemSchema, fromItem);
        case 'craft_search': return read(searchSchema, search);
        case 'craft_mod_pool': return read(poolSchema, pool);
        case 'craft_parse_item': return read(parseSchema, parse);
        case 'craft_prices': return read(pricesSchema, priceSheet, input => input.overrides);
        default: throw new Fault('UNSUPPORTED_ACTION', 'Unknown tool.', 'name');
      }
    } catch (e) {
      const error = asFault(e).detail;
      return readResultSchema.parse({ ...common(), ok: false, error,
        assumed_weights: error.code === 'UNKNOWN_WEIGHT', search_complete: false });
    }
  };
}
