/** @jsxImportSource @/i18n */
import TierBadge from "./TierBadge";
import type { LabCraft } from './useLabCraft';
import type { ItemCraft } from './useItemCraft';
import { modTextAtTier } from '../../lib/engineMap';
import { tierText,translate } from '../../i18n/locale';
import { icon } from '../../art/textures';
import { categoryLabel } from './BaseSelect';

export type Project = LabCraft | ItemCraft;
export function ProjectItem({craft}:{craft:Project}) {
  const lab = 'targets' in craft;
  const {baseId,category,level,modById,engine} = craft;
  const rows = lab ? craft.targets : [...craft.prefixes,...craft.suffixes];
  const art = icon(baseId,category);
  const counts = lab ? craft.counts : {prefix:craft.prefixes.length,suffix:craft.suffixes.length};
  const crafted = rows.filter(t=>['essence','perfect','alloy'].includes(modById.get(t.modId)?.source??''));
  const name = categoryLabel(category);
  const enabled = lab ? craft.canCompute : craft.subPlan && !craft.blockedBy && !craft.computing && craft.target.length>0;
  return <div className="project" data-testid="project-item" data-base-id={baseId}>
    <div className="tooltip-item">
      <header title={baseId}><small>{lab?'Crafting project':'Current item'}</small>
        <b>{translate(name)} · {lab?'Rare target':craft.rarity}</b></header>
      <div className="properties">
        <span>Quality · —</span> · <span>Defences · —</span>
        <div>Item level <b>{level}</b> · <span>Requires level · —</span></div>
        <small>Rare name and unrecorded values · unavailable</small>
      </div>
      <div className="implicit">Implicit · not recorded</div>
      {(['prefix','suffix'] as const).map(side=>rows.map(t=>{
        const m = modById.get(t.modId);
        if (!m || m.type!==side) return null;
        const tags = engine?.data.mods?.get(m.id)?.tags??[];
        const fractured = lab ? craft.fractured.has(m.id):craft.fracturedIds.has(m.id);
        const desecrated = m.source==='desecrated' || (!lab && craft.desecratedIds.has(m.id));
        const pinned = lab && craft.pinned.has(m.id);
        const slot = 'slot' in t ? t.slot : undefined;
        const goal = lab ? t.tierDisplay : craft.target.find(x=>x.modId===m.id)?.tierDisplay;
        const text = tierText(m,t.tierDisplay,modTextAtTier(m,t.tierDisplay));
        return <div className="item-line" key={m.id} data-mod-id={m.id} data-grade={fractured?'fractured':desecrated?'desecrated':m.source} title={m.text}>
          <small>{side==='prefix'?'Prefix modifier':'Suffix modifier'} · {tags.map(translate).join(' · ')}
          {typeof slot==='number' && ' OR '+slot} {pinned && 'Pinned'} {fractured && 'Fractured'} {desecrated?'desecrated':m.source!=='normal' && m.source}</small>
          <div className="item-effect">
            <TierBadge tier={t.tierDisplay} goal={goal} held={!lab} />
            <span>{lab && "◈ "}{text}{!lab && <small> · Tier range</small>}</span>
          </div>
        </div>;
      }))}
      {!rows.length && <p>Choose modifiers in the pool.</p>}
    </div>
    <div className="relic">
      <div className="inventory-slot" title={translate('Representative class image')}>{art ? <img src={art} alt={name}/> : <span>◇</span>}</div>
      <button data-testid="craft" disabled={!enabled} onClick={()=>craft.compute()}>Craft</button>
      <div className="tally"><b translate="no">P{counts.prefix}</b> <b translate="no">S{counts.suffix}</b> <b translate="no">C{new Set(crafted.map(t=>'slot' in t?t.slot??t.modId:t.modId)).size}</b></div>
    </div>
  </div>;
}
