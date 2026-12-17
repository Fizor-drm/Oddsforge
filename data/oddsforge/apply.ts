import abyss from './abyss.json' with { type: 'json' };
import weights from './weights.json' with { type: 'json' };
import type { PatchData } from '../../packages/engine/src/types.ts';

// Apply only to the matching, still unresolved upstream tiers. Never mutate a shared snapshot.
export function withEstimates(data: PatchData): PatchData {
  if (data.patch !== weights.source.patch) return data;
  const mods = new Map(data.mods);
  for (const row of weights.estimates) {
    const mod = mods.get(row.id);
    const weight = row.weight;
    if (!mod || mod.source !== 'normal' || mod.family !== row.family || mod.type !== row.type ||
        !weight || !Number.isFinite(weight) || weight <= 0 || row.n < 5) continue;
    const tiers = mod.tiers.map(t => t.weightSource === 'placeholder:no-counterpart' &&
      t.ilvl === row.ilvl && t.name === row.name && JSON.stringify(t.ranges) === JSON.stringify(row.ranges)
      ? { ...t, weight, weightSource: 'inferred:oddsforge-side-ilvl-median' } : t);
    if (tiers.some((t,i) => t !== mod.tiers[i])) {
      mods.set(mod.id, { ...mod, weightsAssumed: true, tiers });
    }
  }
  const bases = new Map(data.bases);
  if (abyss.source.patch !== data.patch) return { ...data, mods };
  for (const [code, row] of Object.entries(abyss.additions)) {
    for (const baseId of row.bases) {
      const base = bases.get(baseId);
      if (!base) continue;
      const pool = base.pools.desecrated;
      const id = baseId + '/Desecrated_' + code;
      if (mods.has(id) || pool.suffixes.some(key => {
        const current = mods.get(key);
        return current?.text === row.text || (current?.family === row.family &&
          current.tiers.some(t => t.name === row.name && JSON.stringify(t.ranges) === JSON.stringify(row.ranges)));
      })) continue;
      mods.set(id, {
        id, source: 'desecrated', type: 'suffix', family: row.family, families: row.families,
        tags: row.tags, text: row.text, weightsAssumed: true,
        // Same assumed weight as tools/refresh/apply_pools.mjs, never the binary client flag.
        tiers: [{ name: row.name, ilvl: row.ilvl, ranges: row.ranges, weight: 2500,
          weightSource: 'inferred:oddsforge-desecrated' }],
      });
      bases.set(baseId, { ...base, weightsAssumed: true, pools: { ...base.pools,
        desecrated: { ...pool, suffixes: [...pool.suffixes, id] } } });
    }
  }
  return { ...data, mods, bases };
}
