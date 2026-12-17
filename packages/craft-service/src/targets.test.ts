import { describe, expect, it } from 'vitest';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import { resolveBase, targetSchema, validateTargets } from './targets.ts';

const data = loadShippedPatch(SHIPPED_PATCH_DIR);
const base = resolveBase(data, 'Boots_str');
const speed = { mod_id: 'Boots_str/MovementVelocity' };
const fault = (code: string) => expect.objectContaining({ detail: expect.objectContaining({ code }) });

describe('display tier contract', () => {
  it.each([[1, 5], [2, 4], [6, 0], [undefined, 0]])('maps T%s to minimum index %s', (tier_display, index) => {
    expect(validateTargets(data, base, 82, [{ ...speed, tier_display }])).toEqual([
      { modId: speed.mod_id, minTierIndex: index },
    ]);
  });
  it('rejects nonexistent tiers and reports the minimum required level', () => {
    expect(targetSchema.safeParse({ ...speed, minTierIndex: 0 }).success).toBe(false);
    for (const tier_display of [0, 7, 1.5]) {
      expect(() => validateTargets(data, base, 82, [{ ...speed, tier_display }])).toThrow(fault('INVALID_TIER'));
    }
    expect(() => validateTargets(data, base, 81, [{ ...speed, tier_display: 1 }])).toThrow(expect.objectContaining({
      detail: expect.objectContaining({ code: 'ILVL_TOO_LOW', suggestions: [{ action: 'increase_ilvl', required_ilvl: 82 }] }),
    }));
  });
  it('counts alternative slots once, including slot zero; honors base limits', () => {
    const one = { ...base, limits: { prefixes: 1, suffixes: 1, crafted: 1 } };
    const life = { mod_id: 'Boots_str/IncreasedLife' };
    expect(() => validateTargets(data, one, 82, [speed, { ...life, slot: 0 }])).toThrow(fault('AFFIX_LIMIT_EXCEEDED'));
    const alternatives = [speed, life].map(t => ({ ...t, slot: 0 }));
    expect(validateTargets(data, one, 82, alternatives).map(t => t.slot)).toEqual([0, 0]);
  });
  it('checks secondary families across slots but not within an OR slot', () => {
    const life = { mod_id: 'Boots_str/IncreasedLife' };
    const mods = new Map(data.mods);
    mods.set(speed.mod_id, { ...mods.get(speed.mod_id)!, families: ['MovementVelocity', mods.get(life.mod_id)!.family] });
    const patch = { ...data, mods };
    expect(() => validateTargets(patch, base, 82, [speed, life])).toThrow(fault('MOD_GROUP_CONFLICT'));
    expect(validateTargets(patch, base, 82, [speed, life].map(t => ({ ...t, slot: 1 })))).toHaveLength(2);
  });
});
