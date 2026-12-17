import type { z } from 'zod';
import type { PricesFile } from '../../optimizer/src/cost.ts';
import { asFault, Fault, readResultSchema, type Context } from './contracts.ts';
import { freshness, snapshot, type Overrides } from './snapshot.ts';
import { priceSheet, pricesSchema } from './prices.ts';
import { search, searchSchema, pool, poolSchema } from './catalog.ts';
import { parse, parseSchema } from './parse.ts';

export const schemas = { craft_search: searchSchema, craft_mod_pool: poolSchema,
  craft_prices: pricesSchema, craft_parse_item: parseSchema };

export function createService(source: Omit<Context, 'prices'>, file: PricesFile) {
  const { data, essences } = source;
  const original = snapshot(data.patch, file);
  return (name: string, args: unknown, now: Date) => {
    let sheet = original;
    const common = () => ({ ...sheet.provenance, executed_at: now.toISOString(),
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
    try {
      switch (name) {
        case 'craft_search': return read(searchSchema, search);
        case 'craft_mod_pool': return read(poolSchema, pool);
        case 'craft_parse_item': return read(parseSchema, parse);
        case 'craft_prices': return read(pricesSchema, priceSheet, input => input.overrides);
        default: throw new Fault('UNSUPPORTED_ACTION', 'Unknown tool.', 'name');
      }
    } catch (e) {
      return readResultSchema.parse({ ...common(), ok: false, error: asFault(e).detail,
        assumed_weights: false, search_complete: false });
    }
  };
}
