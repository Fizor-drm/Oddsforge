import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';
import { indexPrices, type PricesFile } from '../../optimizer/src/cost.ts';
import { Fault } from './contracts.ts';

const key = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_:/.-]*$/);
const table = z.record(key, z.number().nonnegative());
export const overridesSchema = z.strictObject({ currency: table.optional(), omens: table.optional(), bones: table.optional() });
export type Overrides = z.infer<typeof overridesSchema>;

// Keep an explicit zero. Invalid quotes are absent, never coerced to a number.
function quotes(source: Record<string, number> = {}, overrides: Record<string, number> = {}) {
  const rows = Object.entries({ ...source, ...overrides }).filter(([, v]) => Number.isFinite(v) && v >= 0);
  return Object.freeze(Object.fromEntries(rows.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)));
}

export function snapshot(patch: string, file: PricesFile, overrides: Overrides = {}) {
  if (file.patch && patch !== file.patch) throw new Fault('MISSING_PRICE', 'Patch mismatch.', 'patch');
  const changes = overridesSchema.parse(overrides);
  const comparable = file.unit === 'exalt-equivalent' && !file.basis;
  const indexed = indexPrices(file);
  const meta = Object.freeze(indexed.meta ?? {});
  const prices = Object.freeze({ meta,
    currency: quotes(comparable ? indexed.currency : {}, changes.currency),
    omens: quotes(comparable ? indexed.omens : {}, changes.omens),
    bones: quotes(comparable ? indexed.bones : {}, changes.bones),
  });
  const overridden = Object.keys(changes).flatMap(group =>
    Object.keys(changes[group as keyof Overrides] ?? {}).map(k => `${group}.${k}`)).sort();
  const digest = sha256(utf8ToBytes(JSON.stringify([patch, prices, overridden])));
  const date = z.iso.date().safeParse(meta.updated).data ?? null;
  const provenance = Object.freeze({
    patch, league: meta.league ?? null, prices_as_of: date, prices_precision: date ? 'date' : 'unknown',
    prices_source: meta.source ?? null, prices_estimated: meta.estimated ?? true,
    prices_fetched_at: null, snapshot_id: `sha256:${bytesToHex(digest)}`,
    weights_source: 'Community estimates (poe2db / RePoE), not official game probabilities',
    overrides: Object.freeze(overridden),
  });
  return { prices, provenance, comparable };
}

export function freshness(sheet: ReturnType<typeof snapshot>, now: Date) {
  const { prices_as_of: date, prices_estimated, overrides } = sheet.provenance;
  const today = now.toISOString().slice(0, 10);
  const warnings: string[] = [];
  if (!date || date > today) warnings.push('PRICE_DATE_UNKNOWN');
  else if (date < today) warnings.push('STALE_PRICES');
  if (prices_estimated) warnings.push('ESTIMATED_PRICES');
  if (overrides.length) warnings.push('USER_PRICE_OVERRIDE');
  if (!sheet.comparable) warnings.push('CURRENCY_NOT_CONVERTIBLE');
  return warnings;
}
