import { z } from 'zod';
import { assumedWeightsFor } from '../../engine/src/assumedWeights.ts';
import { baseNameIndex, findBaseInName } from '../../engine/src/baseLookup.ts';
import { parseItemText, type ParsedMod } from '../../engine/src/parseItem.ts';
import { resolveMod } from '../../engine/src/pool.ts';
import { resolveMods, type ResolvedLine } from '../../engine/src/resolveMods.ts';
import { tierDisplay } from '../../engine/src/tierFit.ts';
import type { PatchData } from '../../engine/src/types.ts';
import { Fault, type Context } from './contracts.ts';

export const parseSchema = z.strictObject({ item_text: z.string().trim().min(1).max(16_384) });

function reading(data: PatchData, row: ResolvedLine, source: readonly ParsedMod[]) {
  const header = source[0];
  const candidates = row.modIds.flatMap((mod_id) => {
    const mod = resolveMod(data, mod_id);
    if (header?.side && header.side !== mod.type) return [];
    const tiers = (row.tiersOf.get(mod_id) ?? [])
      .filter((name) => !header?.tierName || name === header.tierName)
      .map((name) => tierDisplay(mod, name)).sort((a, b) => a - b);
    if (header?.tierName && !tiers.length) return [];
    return [{ mod_id, side: mod.type, tiers }];
  });
  const only = candidates.length === 1 ? candidates[0] : undefined;
  return {
    lines: row.lines, candidates, mod_id: only?.mod_id ?? null,
    tier_display: only?.tiers.length === 1 ? only.tiers[0]! : null,
    fractured: source.some((m) => m.fractured), desecrated: source.some((m) => m.desecrated),
    sanctified: row.sanctified,
  };
}

export function parse({ data }: Pick<Context, 'data'>, { item_text }: z.infer<typeof parseSchema>) {
  const item = parseItemText(item_text);
  if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(item_text.replace(/^Note:.*$/gm, ''))) {
    throw new Fault('UNSUPPORTED_LOCALE', 'Copy the item from the English game client.', 'item_text');
  }
  const name = item?.nameLines.at(-1);
  if (!item || !name || (item.itemLevel !== undefined && !Number.isSafeInteger(item.itemLevel))
      || (item.quality !== undefined && !Number.isSafeInteger(item.quality))) {
    throw new Fault('UNRESOLVED_ITEM', 'Expected an English clipboard item with rarity and base.', 'item_text');
  }
  const match = findBaseInName(baseNameIndex(data), name);
  const base = match.id && data.bases.get(match.id);
  if (!base) {
    if (match.ids.length > 1) {
      throw new Fault('AMBIGUOUS_BASE', 'Multiple bases match this item.', 'item_text',
        match.ids.map((base_id) => ({ base_id })));
    }
    throw new Fault('UNKNOWN_BASE', 'No matching base in this patch.', 'item_text');
  }

  const mods = item.mods.filter((m) => m.kind === 'explicit');
  const opts = item.itemLevel === undefined ? {} : { level: item.itemLevel };
  const unresolved: string[] = [];
  const unresolved_mods: ParsedMod[] = [];
  // Advanced braces define a single modifier. Only plain text can have a split reading.
  const groups = item.advanced ? mods.map((m) => [m]) : [mods];
  const explicit = groups.flatMap((group) => {
    const result = resolveMods(data, base, group.flatMap((m) => m.lines), opts);
    unresolved.push(...result.unresolved.map((u) => u.line));
    if (item.advanced && result.unresolved.length) unresolved_mods.push(...group);
    let at = 0;
    const rows = result.resolved.map((row) => {
      // The engine separates unknown lines out. Skip them before collecting a hybrid's flags.
      while (at < group.length && !item.advanced && group[at]!.lines[0]?.trim() !== row.lines[0]) {
        unresolved_mods.push(group[at++]!);
      }
      const source = item.advanced ? group : group.slice(at, at + row.lines.length);
      at += row.lines.length;
      const mod = reading(data, row, source);
      const split_candidates = item.advanced ? [] : (row.alternative ?? []).map((part, i) =>
        reading(data, part, source.slice(i, i + 1)));
      if (!mod.candidates.some((c) => c.tiers.length)) {
        unresolved.push(...row.lines);
        unresolved_mods.push(...source);
      }
      return { ...mod, split_candidates };
    });
    if (!item.advanced) unresolved_mods.push(...group.slice(at));
    return rows;
  });
  const ambiguous = explicit.filter((m) => m.split_candidates.length || m.candidates.length > 1
    || m.candidates.some((c) => c.tiers.length > 1));
  const flags = item_text.split(/\r\n?|\n/).map((s) => s.trim())
    .filter((s) => /^(Corrupted|Fractured Item|Desecrated|Mirrored|Unmodifiable|Unidentified|Split)$/.test(s));
  const fractured = flags.includes('Fractured Item') || mods.some((m) => m.fractured);
  const desecrated = flags.includes('Desecrated') || mods.some((m) => m.desecrated);
  return {
    base_id: base.id, base_name: name, rarity: item.rarity, ilvl: item.itemLevel ?? null,
    quality: item.quality ?? null, advanced: item.advanced, corrupted: item.corrupted,
    fractured, desecrated, flags, explicit, unresolved, unresolved_mods, ambiguous,
    other_mods: item.mods.filter((m) => m.kind !== 'explicit'),
    can_finish_exactly: !unresolved.length && !unresolved_mods.length && !ambiguous.length && !item.corrupted
      && (item.rarity === 'magic' || item.rarity === 'rare') && !!item.itemLevel && explicit.length > 0
      && !flags.some((s) => ['Mirrored', 'Unmodifiable', 'Unidentified'].includes(s))
      && (!fractured || explicit.some((m) => m.fractured)) && (!desecrated || explicit.some((m) => m.desecrated)),
    assumed_weights: assumedWeightsFor(data, base.id).poolAssumed,
  };
}
