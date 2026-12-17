import { z } from 'zod';
import { loadEngine } from '../lib/engine';
import { defaultWorkspace, getWorkspace, type Workspace } from '../lib/workspace';
import { applyPreferences, exclusionsFor, restore, serialize } from '../lib/handoff';
import { toExcludedKeys } from '../lib/currencyPrefs';
import { language } from '../i18n/locale';
import { resolveBase } from '../../packages/craft-service/src/targets';
import { parse } from '../../packages/craft-service/src/parse';

const mod = z.object({mod_id:z.string(),tier_display:z.number().optional(),slot:z.number().optional(),
  pinned:z.boolean().optional(),fractured:z.boolean().optional(),desecrated:z.boolean().optional()});
const inputSchema = z.object({
  base:z.string().optional(),ilvl:z.number().optional(),targets:z.array(mod).default([]),
  item:z.object({base:z.string(),ilvl:z.number(),rarity:z.enum(['normal','rare','magic']),mods:z.array(mod)}).optional(),
  item_text:z.string().optional(),budget_ex:z.number().optional(),base_cost_ex:z.number().optional(),
  runes:z.array(z.string()).default([]),exclude_currencies:z.array(z.string()).default([]),
  effort:z.enum(['quick','standard','deep']).default('standard'),
});

export async function applyInput(raw: Record<string,unknown>) {
  const {data} = await loadEngine();
  const input = inputSchema.parse(raw);
  const omitted = Object.keys(raw).filter(k=>!(k in input));
  let item = input.item;
  if (input.item_text) {
    const parsed = parse({data},{item_text:input.item_text});
    if (!parsed.can_finish_exactly) throw new Error();
    item = inputSchema.shape.item.parse({base:parsed.base_id,ilvl:parsed.ilvl,rarity:parsed.rarity,mods:parsed.explicit});
  }
  const baseId = resolveBase(data,item?.base ?? input.base ?? '').id;
  const level = item?.ilvl ?? input.ilvl;
  if (!level) throw new Error();
  const targets = input.targets.map(t=>({modId:t.mod_id,tierDisplay:t.tier_display ?? data.mods.get(t.mod_id)!.tiers.length,slot:t.slot}));
  const pinned = input.targets.filter(t=>t.pinned).map(t=>t.mod_id);
  const current = getWorkspace();
  const fresh = defaultWorkspace();
  const runes = input.runes;
  let workspace: Workspace;
  if (item && item.rarity !== 'normal') {
    const placed = (side:string) => item.mods.filter(m=>data.mods.get(m.mod_id)!.type===side)
      .map(m=>({modId:m.mod_id,tierDisplay:m.tier_display!,fractured:m.fractured,desecrated:m.desecrated}));
    workspace = {...current,mode:'item',item:{...fresh.item,baseId,level,runes,rarity:item.rarity,
      prefixes:placed('prefix'),suffixes:placed('suffix'),subMode:targets.length?'plan':'check',target:targets}};
    if (pinned.length) omitted.push('pinned');
    if (input.budget_ex!==undefined) omitted.push('budget_ex');
    if (input.base_cost_ex!==undefined) omitted.push('base_cost_ex');
  } else {
    workspace = {...current,mode:'plan',lab:{...fresh.lab,baseId,level,runes,targets,pinned:new Set(pinned),
      budget:String(input.budget_ex??''),baseCost:String(input.base_cost_ex??'')}};
  }
  const exclusions = exclusionsFor(input.exclude_currencies);
  const missing = input.exclude_currencies.filter(k=>!toExcludedKeys(exclusions).includes(k));
  if (missing.length) omitted.push('exclude_currencies ('+missing.join(', ')+')');
  const prefs: Parameters<typeof applyPreferences>[0] = {exclusions,lang:language(),basis:'trade',
    effort:input.effort==='deep'?'exhaustive':input.effort};
  restore(serialize({...prefs,workspace:{...workspace,lab:{...workspace.lab,
    pinned:[...workspace.lab.pinned],fractured:[...workspace.lab.fractured]}}}),data);
  return omitted;
}
