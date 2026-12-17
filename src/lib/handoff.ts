import { z } from 'zod';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import { ALL_GROUPS, setExclusions, toExcludedKeys } from './currencyPrefs';
import { setEffort } from './searchEffort';
import { decodeWorkspace, encodeWorkspace, setWorkspace, type Workspace } from './workspace';
import type { PatchData } from '../../packages/engine/src/types';
import { setLanguage } from '../i18n/locale';

export const serialize = (value: unknown) => JSON.stringify(value, (_, v: unknown) =>
  typeof v === 'number' && !Number.isFinite(v) ? String(v) : v);
export const digest = (value: unknown) => bytesToHex(sha256(utf8ToBytes(serialize(value))));
export const preferences = z.object({
  lang: z.enum(['ja','en']), effort: z.enum(['quick','standard','exhaustive']),
  basis: z.enum(['trade','found']),
  exclusions: z.record(z.string(),z.object({only:z.array(z.string())})).refine(x =>
    Object.entries(x).every(([id,entry]) => {
      const group = ALL_GROUPS.find(g=>g.id===id);
      return group && entry.only.every(k=>group.members.some(m=>m.id===k));
    })),
});

export function applyPreferences(p: z.infer<typeof preferences>) {
  setEffort(p.effort);
  setExclusions(p.exclusions);
  setLanguage(p.lang);
  window.dispatchEvent(new CustomEvent('forge-restore',{detail:p.basis}));
}

export function restore(raw: string, data: PatchData) {
  const value = JSON.parse(raw) as {workspace: Omit<Workspace,'lab'> & {
    lab: Omit<Workspace['lab'],'pinned'|'fractured'> & {pinned:string[];fractured:string[]}
  }};
  if (!Array.isArray(value.workspace.lab.fractured) || !Array.isArray(value.workspace.lab.pinned)) throw new Error();
  const p = preferences.parse(value);
  const ws: Workspace = { ...value.workspace, lab: { ...value.workspace.lab,
    fractured:new Set(value.workspace.lab.fractured), pinned:new Set(value.workspace.lab.pinned) } };
  const encoded = encodeWorkspace(ws);
  const decoded = decodeWorkspace(encoded,data);
  if (!decoded || decoded.dropped.length || encodeWorkspace(decoded.workspace)!==encoded) throw new Error();
  applyPreferences(p);
  setWorkspace(decoded.workspace);
}

// Only translate a key group if it excludes exactly the requested currencies.
export function exclusionsFor(keys: string[]) {
  const wanted = new Set(keys);
  const result: Record<string,{only:string[]}> = {};
  const fits = (list?:readonly string[]) => !!list?.length && list.every(k=>wanted.has(k));
  for (const group of ALL_GROUPS) {
    const only = group.members.filter(m=>fits(m.keys)).map(m=>m.id);
    if (only.length || fits(group.keys)) result[group.id]={only};
  }
  if (toExcludedKeys(result).some(k=>!wanted.has(k))) return {};
  return result;
}
