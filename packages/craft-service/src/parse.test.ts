import { describe, expect, it } from 'vitest';
import { loadPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import { parse, parseSchema } from './parse.ts';

const data = loadPatch(SHIPPED_PATCH_DIR);
const read = (item_text: string) => parse({ data }, parseSchema.parse({ item_text }));
const rare = (mods: string, base = 'Masked Greathelm') =>
  `Rarity: Rare\nKraken Crest\n${base}\n--------\nItem Level: 81\n--------\n${mods}`;

describe('craft_parse_item', () => {
  it('rejects unexpected fields, malformed text, Japanese clipboard text and unknown bases', () => {
    expect(parseSchema.safeParse({ item_text: 'x', extra: 1 }).success).toBe(false);
    expect(parseSchema.safeParse({ item_text: ' ' }).success).toBe(false);
    const fault = (code: string) => expect.objectContaining({ detail: expect.objectContaining({ code, field: 'item_text' }) });
    expect(() => read('not an item')).toThrow(fault('UNRESOLVED_ITEM'));
    expect(() => read('レアリティ: レア\n兜')).toThrow(fault('UNSUPPORTED_LOCALE'));
    expect(() => read(rare('Unknown', 'Missing Base'))).toThrow(fault('UNKNOWN_BASE'));
  });

  it('returns all matching base IDs instead of choosing a pool', () => {
    const bases = new Map(data.bases);
    bases.set('duplicate', { ...bases.get('Helmets_str')!, id: 'duplicate' });
    expect(() => parse({ data: { ...data, bases } }, { item_text: rare('+219 to Armour') })).toThrow(
      expect.objectContaining({ detail: expect.objectContaining({
        code: 'AMBIGUOUS_BASE', suggestions: [{ base_id: 'Helmets_str' }, { base_id: 'duplicate' }],
      }) }));
  });

  it('reads magic names and distinguishes non-explicit lines from occupied affixes', () => {
    const result = read('Rarity: Magic\r\nEnveloped Masked Greathelm\r\n--------\r\nItem Level: 81\r\n--------\r\n+219 to Armour\r\n+5 to Strength (implicit)');
    expect(result).toMatchObject({
      base_id: 'Helmets_str', ilvl: 81, rarity: 'magic', can_finish_exactly: true,
      explicit: [{ mod_id: 'Helmets_str/LocalPhysicalDamageReductionRating', tier_display: 1 }],
      other_mods: [{ kind: 'implicit' }], unresolved: [], ambiguous: [],
    });
  });

  it('does not lose a slot or shift a fracture across an unknown explicit line', () => {
    const result = read(rare('Unknown effect\n+219 to Armour (fractured)'));
    expect(result).toMatchObject({ unresolved: ['Unknown effect'], fractured: true,
      explicit: [{ fractured: true }], can_finish_exactly: false });
  });

  it('preserves flags even when the mod is not identified', () => {
    expect(read(rare('Unseen (desecrated)\n--------\nCorrupted\nFractured Item'))).toMatchObject({
      corrupted: true, fractured: true, desecrated: true, can_finish_exactly: false,
      unresolved_mods: [{ lines: ['Unseen'], desecrated: true }],
    });
    expect(read(rare('+219 to Armour\n--------\nCorrupted')).can_finish_exactly).toBe(false);
  });

  it('serializes all candidates with display tiers; advanced headers settle the side', () => {
    const line = '16% increased Rarity of Items found';
    const result = read(rare(line));
    expect(result.can_finish_exactly).toBe(false);
    expect(result.ambiguous[0]?.candidates).toHaveLength(3);
    expect(JSON.parse(JSON.stringify(result)).ambiguous[0].candidates).toContainEqual({
      mod_id: 'Helmets_str/ItemFoundRarityIncreasePrefix', side: 'prefix', tiers: [1],
    });
    expect(read(rare(`{ Prefix Modifier "Hoarder's" (Tier: 1) }\n${line}`))).toMatchObject({
      advanced: true, ambiguous: [], explicit: [{ mod_id: 'Helmets_str/ItemFoundRarityIncreasePrefix', tier_display: 1 }],
    });
  });

  it('keeps the two-mod interpretation of a hybrid and discloses inferred pool weights', () => {
    const result = read(rare('188% increased Physical Damage\n+113 to Accuracy Rating', 'Heavy Bow'));
    expect(result.assumed_weights).toBe(true);
    expect(result.can_finish_exactly).toBe(false);
    expect(result.ambiguous[0]?.split_candidates).toMatchObject([
      { mod_id: 'Bows/LocalPhysicalDamagePercent' }, { mod_id: 'Bows/LocalAccuracyRating' },
    ]);
  });
});
