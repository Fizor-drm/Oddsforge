/** @jsxImportSource @/i18n */
import { useState } from 'react';
import { official, translate } from '../../i18n/locale';
import type { Project } from './ProjectItem';

export function BaseLookup({craft}:{craft:Project}) {
  const [query,setQuery] = useState('');
  const term = query.trim().toLowerCase();
  const hits = term ? craft.bases.flatMap(b=>(craft.engine?.data.bases?.get(b.id)?.bases??[])
    .filter(name=>[name,official(name)??''].some(v=>v.toLowerCase().includes(term)))
    .map(name=>({id:b.id,name}))) : [];
  return <details className="base-lookup">
    <summary>Find base by name</summary>
    <input type="search" data-testid="base-search" aria-label="Find base by name" placeholder="Enter a Japanese or English name"
      value={query} onChange={e=>setQuery(e.target.value)}/>
    {term && !hits.length && <p>No matches</p>}
    {hits.slice(0,30).map(b=><button key={b.id+b.name} data-base-id={b.id} data-base-name={b.name} translate="no" title={b.name}
      onClick={e=>{craft.changeBase(b.id,b.name);setQuery('');e.currentTarget.closest('details')?.removeAttribute('open')}}>
      {translate(b.name)} · {b.id}</button>)}
  </details>;
}
