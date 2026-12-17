import { z } from 'zod';
import type { PatchData } from '../../engine/src/types.ts';
import type { Prices } from '../../optimizer/src/cost.ts';

export interface Context {
  readonly data: PatchData;
  readonly prices: Prices;
  readonly essences: unknown;
}

const codes = z.enum([
  'UNKNOWN_BASE', 'AMBIGUOUS_BASE', 'UNKNOWN_MOD', 'INVALID_TIER', 'ILVL_TOO_LOW',
  'MOD_GROUP_CONFLICT', 'AFFIX_LIMIT_EXCEEDED', 'UNRESOLVED_ITEM', 'MISSING_PRICE',
  'UNKNOWN_WEIGHT', 'SEARCH_TIMEOUT', 'UNSUPPORTED_ACTION', 'UNSUPPORTED_LOCALE',
]);
export const errorSchema = z.strictObject({
  code: codes, message: z.string(), field: z.string(), retryable: z.boolean(),
  suggestions: z.array(z.record(z.string(), z.json())),
});

export class Fault extends Error {
  readonly detail: z.infer<typeof errorSchema>;
  constructor(code: z.infer<typeof codes>, message: string, field: string, suggestions: Record<string, unknown>[] = []) {
    super(message);
    this.detail = errorSchema.parse({ code, message, field, suggestions, retryable: code === 'SEARCH_TIMEOUT' });
  }
}

export function asFault(error: unknown): Fault {
  if (error instanceof Fault) return error;
  if (error instanceof z.ZodError) {
    const issue = error.issues[0];
    const field = issue?.path.join('.') || 'input';
    return new Fault(field.endsWith('tier_display') ? 'INVALID_TIER' : 'UNSUPPORTED_ACTION',
      issue?.message ?? 'Invalid arguments', field);
  }
  return new Fault('UNSUPPORTED_ACTION', 'Could not process this request.', 'request');
}

export const syncSchema = z.strictObject({
  upstream_commit: z.string().regex(/^[0-9a-f]{40}$/), synced_at: z.iso.datetime(),
});
export type Sync = z.infer<typeof syncSchema>;

// A read has no solver, so null is distinct from a failed or exact solve.
export const readResultSchema = z.object({
  patch: z.string(), league: z.string().nullable(), prices_as_of: z.iso.date().nullable(),
  prices_precision: z.enum(['date', 'unknown']), prices_source: z.string().nullable(),
  prices_estimated: z.boolean(), snapshot_id: z.string(), executed_at: z.iso.datetime(),
  prices_fetched_at: z.iso.datetime().nullable(), weights_source: z.string(), assumed_weights: z.boolean(),
  upstream_sync: syncSchema.nullable().optional(), engine_version: z.string().optional(),
  bound: z.enum(['exact', 'lower', 'upper']).nullable(), feasible: z.boolean().nullable(), converged: z.boolean().nullable(), search_complete: z.boolean(),
  warnings: z.array(z.string()), overrides: z.array(z.string()),
}).and(z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), input: z.json(), result: z.record(z.string(), z.json()) }),
  z.object({ ok: z.literal(false), error: errorSchema }),
]));
