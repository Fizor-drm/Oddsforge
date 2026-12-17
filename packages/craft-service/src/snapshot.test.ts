import { expect, it } from 'vitest';
import { asFault, Fault, readResultSchema } from './contracts.ts';
import { freshness, snapshot } from './snapshot.ts';

const fixture = {
  patch: '1', league: 'Test', updated: '2026-12-17', source: 'Fixture', unit: 'exalt-equivalent',
  prices: { exalt: 1, chaos: 7, annul: NaN, augment: -1, regal: Infinity }, estimated: true,
};

it('AC02/11/20/26 freezes the effective sheet, flags estimates and warns on the next UTC date', () => {
  const file = structuredClone(fixture);
  const sheet = snapshot('1', file, { currency: { chaos: 0 } });
  file.prices.exalt = 99;
  expect(sheet.prices.currency).toEqual({ exalt: 1, chaos: 0 });
  expect(Object.isFrozen(sheet.prices.currency)).toBe(true);
  expect(sheet.provenance).toMatchObject({ patch: '1', league: 'Test', prices_as_of: '2026-12-17',
    prices_source: 'Fixture', prices_precision: 'date', prices_estimated: true, overrides: ['currency.chaos'] });
  expect(sheet.provenance.snapshot_id).not.toBe(snapshot('1', fixture).provenance.snapshot_id);
  expect(freshness(sheet, new Date('2026-12-17T23:59:59Z'))).toEqual(['ESTIMATED_PRICES', 'USER_PRICE_OVERRIDE']);
  expect(freshness(sheet, new Date('2026-12-18'))).toContain('STALE_PRICES');
  expect(snapshot('1', { ...fixture, basis: 'found' }).prices.currency).toEqual({});
});

it('distinguishes timeout from invalid goals, and rejects non-JSON responses', () => {
  expect(asFault(new Fault('SEARCH_TIMEOUT', 'Stopped', 'effort')).detail.retryable).toBe(true);
  expect(asFault(new Fault('ILVL_TOO_LOW', 'Too low', 'ilvl')).detail.retryable).toBe(false);
  const output = { ...snapshot('1', fixture).provenance, ok: true, input: {}, executed_at: new Date().toISOString(),
    bound: null, feasible: null, converged: null, search_complete: true, warnings: [], assumed_weights: false };
  for (const value of [Infinity, NaN, new Map()]) {
    expect(readResultSchema.safeParse({ ...output, result: { value } }).success).toBe(false);
  }
  expect(readResultSchema.safeParse({ ...output, result: { value: null } }).success).toBe(true);
});
