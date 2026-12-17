import type { PasteReading, itemModsFrom } from '../../lib/pasteItem';
import type { EngineMod } from '../../lib/engineTypes';
import { translate } from '../../i18n/locale';

// Keep clipboard text out of links, calculation inputs and chat. Editing a mod
// creates a new object so that a stale roll cannot follow it to another tier.
const rolls = new WeakMap<object,string[]>();
const headers = new WeakMap<object,{rareName?:string;implicit:readonly string[]}>();
export function rememberName(item:{prefixes:object;suffixes:object},rareName:string) {
  for (const list of [item.prefixes,item.suffixes]) headers.set(list,{rareName,implicit:[]});
}
export function rememberPaste(reading:PasteReading,mods:ReturnType<typeof itemModsFrom>) {
  const info = {rareName:reading.rareName, implicit:reading.skipped.find(s=>s.kind==='implicit')?.lines??[]};
  for (const list of [mods.prefixes,mods.suffixes]) {
    headers.set(list,info);
    for(const held of list) {
      const row=reading.rows.find(r=>r.modId===held.modId && r.tierDisplay===held.tierDisplay);
      if(!row || row.sanctified) continue;
      const raw=row.lines.join(' ').replace(/\(\s*[+-]?\d+(?:\.\d+)?\s*[-–]\s*[+-]?\d+(?:\.\d+)?\s*\)/g,'');
      rolls.set(held,raw.match(/\d+(?:\.\d+)?/g)??[]);
    }
  }
}
export const pastedHeader = (list:object)=>headers.get(list);
export function heldText(held:{tierDisplay:number},mod:EngineMod) {
  const values=rolls.get(held);
  const ranges=mod.tiers.find(t=>t.display===held.tierDisplay)?.values;
  const template=translate(mod.text);
  if(!values?.length || values.length!==ranges?.length || values.length!==template.split('#').length-1) return;
  let i=0;
  return template.replace(/#/g,()=>values[i]+' ('+ranges[i++]+')');
}
