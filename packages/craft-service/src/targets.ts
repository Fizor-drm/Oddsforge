import { z } from 'zod';
import { baseNameIndex, findBase } from '../../engine/src/baseLookup.ts';
import { limitsOf } from '../../engine/src/item.ts';
import { familiesOf, resolveMod } from '../../engine/src/pool.ts';
import { isEssenceMod } from '../../engine/src/probability.ts';
import { currentBaseId, type ItemBase, type PatchData } from '../../engine/src/types.ts';
import type { TierTarget } from '../../optimizer/src/optimize.ts';
import { slotIndexGroups } from '../../optimizer/src/slots.ts';
import { Fault } from './contracts.ts';

export const targetSchema = z.strictObject({
  mod_id: z.string().trim().min(1).max(256),
  tier_display: z.int().positive().optional(),
  slot: z.int().nonnegative().optional(),
});
export type Target = z.infer<typeof targetSchema>;

export function resolveBase(data: PatchData, name: string): ItemBase {
  const key = name.trim().toLowerCase();
  const rows = [...data.bases.values()];
  const id = currentBaseId(data, name.trim()) ?? rows.find(b => b.id.toLowerCase() === key)?.id;
  if (id) return data.bases.get(id)!;
  const printed = findBase(baseNameIndex(data), name).ids;
  const matches = printed.length ? rows.filter(b => printed.includes(b.id))
    : rows.filter(b => b.name.toLowerCase() === key || b.category.toLowerCase() === key);
  if (matches.length === 1) return matches[0]!;
  if (matches.length) throw new Fault('AMBIGUOUS_BASE', 'Choose a specific base.', 'base',
    matches.map(b => ({ base: b.id })));
  throw new Fault('UNKNOWN_BASE', 'Unknown base.', 'base');
}

export function poolIds(base: ItemBase): Set<string> {
  const { normal, desecrated, essence } = base.pools;
  return new Set([normal, desecrated, essence].flatMap(p => [...p.prefixes, ...p.suffixes]));
}

// Edit distance over the local pool only: suggestions must actually belong to this base.
function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const prev = row[j]!;
      row[j] = Math.min(prev + 1, row[j - 1]! + 1, diagonal + Number(a[i - 1] !== b[j - 1]));
      diagonal = prev;
    }
  }
  return row[b.length]!;
}

export function requireMod(data: PatchData, ids: ReadonlySet<string>, modId: string, field: string) {
  const mod = data.mods.get(modId);
  if (mod && ids.has(modId)) return mod;
  const key = modId.toLowerCase();
  const near = [...ids].map(id => ({ id, score: distance(key, id.toLowerCase()) }))
    .sort((a, b) => a.score - b.score).slice(0, 3).map(({ id }) => ({ mod_id: id }));
  throw new Fault('UNKNOWN_MOD', 'Choose a mod from this base.', field, near);
}

export function validateTargets(data: PatchData, base: ItemBase, ilvl: number, targets: readonly Target[]): TierTarget[] {
  if (!targets.length) throw new Fault('UNSUPPORTED_ACTION', 'Specify at least one target.', 'targets');
  const ids = poolIds(base);
  const seen = new Set<string>();
  const result = targets.map(({ mod_id: modId, tier_display, slot }, i) => {
    const field = `targets[${i}]`;
    const mod = requireMod(data, ids, modId, `${field}.mod_id`);
    if (seen.has(modId)) throw new Fault('MOD_GROUP_CONFLICT', 'Duplicate modifier.', field);
    seen.add(modId);
    const n = mod.tiers.length;
    const display = tier_display ?? n;
    if (!Number.isInteger(display) || display < 1 || display > n) {
      throw new Fault('INVALID_TIER', `Expected T1 through T${n}.`, `${field}.tier_display`);
    }
    const minTierIndex = n - display;
    const required = mod.tiers[minTierIndex]!.ilvl;
    if (required > ilvl) throw new Fault('ILVL_TOO_LOW', 'Target cannot roll at this item level.', field,
      [{ action: 'increase_ilvl', required_ilvl: required }]);
    return { modId, minTierIndex, ...(slot === undefined ? {} : { slot }) };
  });

  const limits = limitsOf(base);
  const remaining = { prefix: limits.prefixes, suffix: limits.suffixes };
  const occupied = new Set<string>();
  // Track legal (crafted, desecrated) counts, not the Cartesian product of alternate mods.
  let counts = [{ crafted: 0, carved: 0 }];
  for (const indices of slotIndexGroups(result)) {
    const mods = indices.map(i => resolveMod(data, result[i]!.modId));
    const side = mods[0]!.type;
    const field = `targets[${indices[0]}]`;
    if (mods.some(m => m.type !== side)) throw new Fault('UNSUPPORTED_ACTION', 'Alternatives must share an affix side.', field);
    if (--remaining[side] < 0) throw new Fault('AFFIX_LIMIT_EXCEEDED', `Too many ${side} slots.`, field);
    const groups = new Set(mods.flatMap(familiesOf));
    for (const family of groups) {
      if (occupied.has(family)) throw new Fault('MOD_GROUP_CONFLICT', `Conflicting family: ${family}.`, field);
      occupied.add(family);
    }
    const next = new Map<string, typeof counts[number]>();
    for (const c of counts) for (const m of mods) {
      const crafted = c.crafted + Number(isEssenceMod(m));
      const carved = c.carved + Number(m.source === 'desecrated');
      if (crafted <= limits.crafted && carved <= 1) next.set(`${crafted}:${carved}`, { crafted, carved });
    }
    counts = [...next.values()];
    if (!counts.length) throw new Fault('AFFIX_LIMIT_EXCEEDED', 'Crafted or desecrated limit exceeded.', field);
  }
  return result;
}
