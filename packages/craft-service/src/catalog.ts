import { z } from 'zod';
import { assumedWeightsFor, modAssumed } from '../../engine/src/assumedWeights.ts';
import { resolveMod } from '../../engine/src/pool.ts';
import type { Mod } from '../../engine/src/types.ts';
import type { Context } from './contracts.ts';
import { poolIds, requireMod, resolveBase, targetSchema } from './targets.ts';

const text = z.string().trim().min(1).max(256);
const level = z.int().min(1).max(100);
const limit = z.int().min(1).max(100).optional();
export const searchSchema = z.strictObject({
  query: text, kind: z.enum(['base', 'mod', 'currency', 'essence', 'omen']).optional(),
  base: text.optional(), ilvl: level.optional(), limit,
});
export const poolSchema = z.strictObject({
  base: text, ilvl: level, mod_id: targetSchema.shape.mod_id.optional(), query: text.optional(),
  affix: z.enum(['prefix', 'suffix']).optional(),
  source: z.enum(['normal', 'essence', 'perfect_essence', 'desecrated']).optional(),
  offset: z.int().nonnegative().optional(), limit,
});

const normalize = (s: string) => s.toLowerCase().replace(/[_\s]+/g, ' ').trim();
const matches = (query: string, ...values: string[]) => values.some(v => normalize(v).includes(query));
const modMatches = (m: Mod, q: string) => matches(q, m.id, m.text ?? '', m.family, ...m.tiers.map(t => t.name));

export function pool({ data }: Context, input: z.infer<typeof poolSchema>) {
  const { ilvl, offset = 0, limit = 20, mod_id, affix, source } = input;
  const base = resolveBase(data, input.base);
  const ids = poolIds(base);
  const query = normalize(input.query ?? '');
  const mods = mod_id ? [requireMod(data, ids, mod_id, 'mod_id')] : [...ids].map(id => resolveMod(data, id));
  const eligible = mods.filter(m => (!affix || affix === m.type) && (!source || source === m.source)
    && (!query || modMatches(m, query)) && m.tiers.some(t => t.ilvl <= ilvl));
  const page = eligible.slice(offset, offset + limit).map(m => ({
    mod_id: m.id, name: m.text ?? m.id, affix: m.type, source: m.source, family: m.family,
    assumed_weights: modAssumed(data, m.id),
    // Number before filtering so a locked T1 never promotes T2 to T1.
    tiers: m.tiers.flatMap((t, i) => t.ilvl > ilvl ? [] : [{
      tier_display: m.tiers.length - i, name: t.name, required_ilvl: t.ilvl, ranges: t.ranges,
      weight: t.weight, assumed: t.weightSource != null, weight_source: t.weightSource ?? null,
    }]).reverse(),
  }));
  return {
    base: base.id, ilvl, total: eligible.length, next_offset: offset + limit < eligible.length ? offset + limit : null,
    prefixes: page.filter(m => m.affix === 'prefix'), suffixes: page.filter(m => m.affix === 'suffix'),
    assumed_weights: assumedWeightsFor(data, base.id).poolAssumed,
  };
}

const orbNames: Record<string, string> = {
  transmute: 'Orb of Transmutation', augment: 'Orb of Augmentation', regal: 'Regal Orb',
  alchemy: 'Orb of Alchemy', chaos: 'Chaos Orb', exalt: 'Exalted Orb', annul: 'Orb of Annulment',
  vaal: 'Vaal Orb', divine: 'Divine Orb', desecrate: 'Desecration',
};
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const essenceFile = z.object({ essences: z.array(z.object({
  name: z.string(), tiers: z.record(z.string(), z.array(z.string())),
})) });

type Hit = {
  kind: NonNullable<z.infer<typeof searchSchema>['kind']>; id: string; name: string;
  base?: string; mod_id?: string; mod_ids?: string[]; affix?: string; source?: string; assumed_weights?: boolean;
};

export function search({ data, prices, essences }: Context, input: z.infer<typeof searchSchema>) {
  const { kind, ilvl = 100, limit = 10 } = input;
  const query = normalize(input.query);
  const all = [...data.bases.values()];
  // Discovery accepts a whole category (e.g. Boots); a pool must resolve to a single base.
  const key = input.base?.toLowerCase();
  const category = key && !all.some(b => b.id.toLowerCase() === key) ? all.filter(b => b.category.toLowerCase() === key) : [];
  const bases = !input.base ? all : category.length ? category : [resolveBase(data, input.base)];
  const hits: Hit[] = [];
  const available = new Set<string>();
  for (const b of bases) {
    const assumed = assumedWeightsFor(data, b.id).poolAssumed;
    if (!kind || kind === 'base') {
      const printed = b.bases?.find(n => matches(query, n));
      if (printed || matches(query, b.id, b.name, b.category)) hits.push({
        kind: 'base', id: b.id, base: b.id, name: printed ?? b.name,
        assumed_weights: assumed,
      });
    }
    if (kind && kind !== 'mod' && kind !== 'essence') continue;
    for (const id of poolIds(b)) {
      const m = resolveMod(data, id);
      if (!m.tiers.some(t => t.ilvl <= ilvl)) continue;
      available.add(id);
      if (kind !== 'essence' && modMatches(m, query)) hits.push({
        kind: 'mod', id, mod_id: id, name: m.text ?? id, base: b.id, affix: m.type, source: m.source,
        assumed_weights: assumed || modAssumed(data, id),
      });
    }
  }
  if (!kind || kind === 'essence') {
    const parsed = essenceFile.safeParse(essences);
    for (const e of parsed.data?.essences ?? []) for (const [grade, ids] of Object.entries(e.tiers)) {
      const prefix = grade === 'NORMAL' ? '' : `${title(grade)} `;
      const name = e.name.endsWith('Alloy') ? e.name : `${prefix}Essence of ${e.name}`;
      if (!matches(query, name)) continue;
      const mod_ids = ids.filter(id => available.has(id) && data.mods.get(id)?.tiers.some(t =>
        t.ilvl <= ilvl && normalize(t.name) === normalize(name)));
      if (mod_ids.length) hits.push({ kind: 'essence', id: name, name, mod_ids });
    }
  }
  if (!kind || kind === 'currency') {
    for (const id of Object.keys(prices.currency)) {
      const [orb, grade] = id.split('_');
      const label = orbNames[orb!];
      if (!label || id.includes(':')) continue;
      const name = grade ? `${title(grade)} ${label}` : label;
      if (matches(query, id, name)) hits.push({ kind: 'currency', id, name });
    }
    for (const id of Object.keys(prices.bones ?? {})) {
      const [bone, grade] = id.split('_');
      const name = `${grade ? title(grade) : 'Preserved'} ${title(bone!)}`;
      if (matches(query, id, name)) hits.push({ kind: 'currency', id, name });
    }
  }
  if (!kind || kind === 'omen') for (const id of Object.keys(prices.omens)) {
    const name = id.replace(/^Omenofthe/, 'Omen of the').replace(/^Omenof/, 'Omen of').replace(/([a-z])([A-Z])/g, '$1 $2');
    if (matches(query, id, name)) hits.push({ kind: 'omen', id, name });
  }
  const exact = (h: Hit) => Number(normalize(h.id) === query || normalize(h.name) === query);
  const results = hits.sort((a, b) => exact(b) - exact(a)).slice(0, limit);
  return { results, total: hits.length, assumed_weights: results.some(h => h.assumed_weights) };
}
