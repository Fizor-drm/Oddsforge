/** @jsxImportSource @/i18n */
import { Digits } from "./Digits";
import TierBadge from "./TierBadge";
import { translate } from '../../i18n/locale';
import { useState, type ReactNode } from 'react';
import type { Engine, EngineMod } from '../../lib/engine';

export type PoolData = Engine['data'] | null | undefined;

export function TierTable({ mod, data, disabled, onAdd, selected, remove }: {
  mod: EngineMod; data: PoolData; disabled: boolean; onAdd: (tier: number) => void; selected?: number; remove?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const raw = data?.mods?.get(mod.id);
  return <><details className="forge-tiers" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary data-testid={"tiers-"+mod.id} aria-label={'Tiers · ' + mod.text} title="Show tier rolls and weights">{mod.tiers.length}</summary></details>
    {open && <table>
      <caption>{mod.id}</caption>
      <thead><tr><th>Tier</th><th>Roll</th><th>iLv</th><th>Weight</th><th>Action</th></tr></thead>
      <tbody>{mod.tiers.map(t => {
        const tier = raw?.tiers[raw.tiers.length - t.display];
        const unknown = tier?.weightSource?.startsWith('placeholder:');
        const active = selected===t.display;
        return <tr key={t.display} data-selected={active} onClick={() => { if (!disabled) { if(active && remove) remove(); else onAdd(t.display); } }}>
          <td><TierBadge tier={t.display} /></td>
          <td><Digits value={t.values.join(' / ') || '—'}/></td><td><Digits value={t.ilvl}/></td>
          <td title={tier?.weightSource}><Digits value={unknown ? '?' : tier?.weight ?? '—'}/></td>
          <td><button data-testid={'tier-'+mod.id+'-'+t.display} aria-pressed={active} disabled={disabled} aria-label={translate(active?'Clear target':'Choose tier')+' · '+translate(mod.text)+' T'+t.display}>{active?'Clear target':selected?'Change':'Select'}</button></td>
        </tr>;
      })}</tbody>
    </table>}
  </>;
}

export function poolKeys(e: React.KeyboardEvent<HTMLDivElement>) {
  if (e.nativeEvent.isComposing || !['ArrowDown','ArrowUp','Enter'].includes(e.key)) return;
  const input = e.currentTarget.querySelector('input');
  const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('details[open].forge-group [data-add]:enabled')].filter(b=>!b.closest('[hidden]'));
  const index = buttons.indexOf(e.target as HTMLButtonElement);
  if (!buttons.length || (index < 0 && e.target !== input)) return;
  if (e.key === 'Enter') {
    if (index < 0) { e.preventDefault(); buttons[0]?.click(); }
    else { e.preventDefault(); buttons[index]?.click(); input?.focus(); }
    return;
  }
  e.preventDefault();
  const next = e.key === 'ArrowDown' ? index + 1 : index < 0 ? buttons.length - 1 : index - 1;
  (buttons[next] ?? input)?.focus();
}

export function Tags({mod,data}:{mod:EngineMod;data:PoolData}) {
  return <span className="affix-tags">{data?.mods?.get(mod.id)?.tags?.map(tag=>
    <small key={tag} data-tag={tag}>{tag}</small>)}</span>;
}
export function AffixTabs({children}:{children:[ReactNode,ReactNode]}) {
  const [tab,setTab] = useState(0);
  return <>
    <nav className="affix-tabs" aria-label="Affix type">
      {['All','Prefixes','Suffixes','Implicits'].map((t,i)=><button key={t} data-testid={'tab-'+t.toLowerCase()}
        aria-pressed={tab===i} onClick={()=>setTab(i)}>{t}</button>)}
    </nav>
    <div className="affix-panels flex flex-col min-w-0">
    <div hidden={tab!==0 && tab!==1}>{children[0]}</div>
    <div hidden={tab!==0 && tab!==2}>{children[1]}</div>
    </div>
    {tab===3 && <div className="implicit-note">Implicit modifiers are not in this pool. Select a prefix or suffix to plan a craft.</div>}
  </>;
}
