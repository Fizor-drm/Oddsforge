import type { Workspace } from '../lib/workspace';
import type { ItemModInput } from '../lib/engineTypes';

function mod({ modId, tierDisplay, fractured, desecrated }: ItemModInput) {
  return { mod_id: modId, tier_display: tierDisplay, fractured, desecrated };
}
export function screen(ws: Workspace, exclude_currencies: string[]) {
  if (ws.mode !== 'plan' && ws.mode !== 'item') return undefined;
  const { lab, item } = ws;
  const state = ws.mode === 'item' ? item : lab;
  const identity = { base: state.baseId, ilvl: state.level, runes: state.runes };
  const targets = (ws.mode === 'item' ? item.target : lab.targets)
    .map(t => ({ ...mod(t), slot: t.slot }));
  const goal = { targets, exclude_currencies, spare: state.spare };
  if (ws.mode === 'item') return { ...goal, item: { ...identity, rarity: item.rarity,
    mods: [...item.prefixes, ...item.suffixes].map(mod) } };
  return { ...identity, ...goal, pinned_ids: [...lab.pinned], fractured_ids: [...lab.fractured],
    budget_ex: lab.budget.trim() ? Number(lab.budget) : undefined,
    base_cost_ex: lab.baseCost.trim() ? Number(lab.baseCost) : undefined };
}
