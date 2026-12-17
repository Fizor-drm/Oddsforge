import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../../engine/src/loadPatch.ts';
import type { PricesFile } from '../../../optimizer/src/cost.ts';
import { createService, type Response } from '../service.ts';

export const data = loadShippedPatch(SHIPPED_PATCH_DIR);
export const file = JSON.parse(readFileSync(join(import.meta.dirname,
  'boots-2026-12-17.json'), 'utf8')) as PricesFile;
export const source = { data, essences: [] };
export const call = createService(source, file);
export const now = new Date('2026-12-17');
export const base = 'Boots_dex_int';
export const target = (name: string) => ({ mod_id: base + '/' + name });
export const targets = ['MovementVelocity', 'IncreasedLife', 'FireResistance'].map(target);
export const input = { base, ilvl: 82, targets };
export const mods = targets.map(t => ({ ...t, tier_display: 1 }));
export const item = { base, ilvl: 82, rarity: 'rare', mods };
export function result(reply: Response) {
  if (!reply.ok) throw new Error(JSON.stringify(reply.error));
  return reply.result;
}
