import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import { pool, poolSchema, search, searchSchema } from './catalog.ts';
import type { Context } from './contracts.ts';

const ctx: Context = {
  data: loadShippedPatch(SHIPPED_PATCH_DIR),
  essences: JSON.parse(readFileSync(join(SHIPPED_PATCH_DIR, 'essences.json'), 'utf8')),
  prices: { currency: { exalt: 1, exalt_greater: 2 }, omens: { OmenoftheLiege: 1 } },
};
const boots = { base: 'Boots_str', ilvl: 82 };

describe('craft_search', () => {
  it('discovers concrete IDs across a category and narrows to a printed base', () => {
    const input = { query: 'movement SPEED', kind: 'mod', base: 'Boots', ilvl: 82, limit: 2 } as const;
    const hits = search(ctx, input);
    expect(hits.results).toHaveLength(2);
    expect(hits.total).toBeGreaterThan(2);
    expect(hits.results.every(h => h.base?.startsWith('Boots_'))).toBe(true);
    const printed = search(ctx, { kind: 'base', query: 'bronze greaves' });
    expect(printed.results[0]?.base).toBe(boots.base);
    const low = search(ctx, { ...input, base: 'Bronze Greaves', ilvl: 1 });
    expect(low.results.map(h => h.mod_id)).toEqual(['Boots_str/MovementVelocity']);
  });

  it('finds display names, including multiword omens and base-specific essence grades', () => {
    expect(search(ctx, { query: 'greater exalted orb' }).results[0]?.id).toBe('exalt_greater');
    expect(search(ctx, { query: 'omen of the liege' }).results[0]?.id).toBe('OmenoftheLiege');
    const query = { kind: 'essence', query: 'Perfect Essence of Hysteria', ...boots } as const;
    expect(search(ctx, query).results[0]?.mod_ids).toContain('Boots_str/PerfectEssence_MovementVelocity');
    expect(search(ctx, { ...query, ilvl: 1 }).total).toBe(0);
  });
});

describe('craft_mod_pool', () => {
  it('filters before pagination, retains true display numbers and reports weights', () => {
    const input = { ...boots, affix: 'prefix', source: 'normal', ilvl: 81 } as const;
    const all = pool(ctx, input);
    const first = pool(ctx, { ...input, limit: 2 });
    expect(first.next_offset).toBe(2);
    expect(first.suffixes).toEqual([]);
    const rest = pool(ctx, { ...input, offset: first.next_offset! });
    expect([...first.prefixes, ...rest.prefixes]).toEqual(all.prefixes);
    expect(rest.next_offset).toBeNull();
    const speed = pool(ctx, { ...input, query: 'movement speed' });
    expect(speed.total).toBe(1);
    expect(speed.prefixes[0]?.tiers[0]).toMatchObject({ tier_display: 2, required_ilvl: 65, weight: 1000, assumed: false });
  });

  it('flags the entire pool even if a page omits inferred mods', () => {
    const base = [...ctx.data.bases.values()].find(b => b.weightsAssumed)!;
    const result = pool(ctx, { base: base.id, ilvl: 82, offset: 10000 });
    expect(result.prefixes).toEqual([]);
    expect(result.assumed_weights).toBe(true);
  });

  it('rejects ambiguous bases and suggests local IDs for typos', () => {
    expect(() => pool(ctx, { ...boots, base: 'Boots' })).toThrow(expect.objectContaining({
      detail: expect.objectContaining({ code: 'AMBIGUOUS_BASE' }),
    }));
    expect(() => pool(ctx, { ...boots, mod_id: 'Boots_str/MovementVelocit' })).toThrow(expect.objectContaining({
      detail: expect.objectContaining({ code: 'UNKNOWN_MOD', field: 'mod_id',
        suggestions: expect.arrayContaining([{ mod_id: 'Boots_str/MovementVelocity' }]) }),
    }));
  });

  it('rejects extra keys, blank queries and unbounded pages', () => {
    expect(searchSchema.safeParse({ query: '  ' }).success).toBe(false);
    expect(poolSchema.safeParse({ ...boots, minTierIndex: 0 }).success).toBe(false);
    expect(poolSchema.safeParse({ ...boots, limit: 101 }).success).toBe(false);
  });
});
