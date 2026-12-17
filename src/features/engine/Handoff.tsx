/** @jsxImportSource @/i18n */
import { Digits } from "./Digits";
import { useEffect, useMemo, useState } from 'react';
import { snapshot } from '../../../packages/craft-service/src/snapshot';
import { FOUND_PRICES } from '../../../packages/optimizer/src/foundPrices';
import type { Engine } from '../../lib/engine';
import { useWorkspace } from '../../lib/workspace';
import { useEffort } from '../../lib/searchEffort';
import { useExclusions, toExcludedKeys } from '../../lib/currencyPrefs';
import { screen } from '../../chat/context';
import { language } from '../../i18n/locale';
import { digest, restore, serialize } from '../../lib/handoff';
import type { ItemCraft } from './useItemCraft';
import type { LabCraft } from './useLabCraft';

export function Copy({ value, state=false }: {value: unknown; state?:boolean}) {
  const [message,setMessage] = useState('');
  return <>
    <button data-testid={state?'copy-state':'copy-result'} onClick={() => { void (async () => {
      try { await navigator.clipboard.writeText(serialize(value)); setMessage('Copied'); }
      catch { setMessage('Allow clipboard access and retry.'); }
    })(); }}>{state?'Copy state JSON':'Copy result JSON'}</button>
    {message && <small role="status">{message}</small>}
  </>;
}

export function Handoff({craft,engine,found}:{craft:LabCraft|ItemCraft;engine:Engine;found?:boolean}) {
  const ws = useWorkspace();
  const exclusions = useExclusions();
  const effort = useEffort();
  const [raw,setRaw] = useState('');
  const [copyNote,setCopyNote] = useState('');
  const [error,setError] = useState(false);
  const {markov,solvedReq,markovEffort} = craft;
  const plan = 'result' in craft ? (craft.targets.length?craft.result:null) : craft.subPlan ? craft.plan : null;
  const alternatives = 'alts' in craft && craft.targets.length ? craft.alts : null;
  const source = useMemo(()=>{
    const patch = engine.data.patch;
    const sheet = engine.prices;
    if (found) return {patch,league:null,prices_as_of:null,snapshot_id:'found:'+digest(FOUND_PRICES)};
    if (patch && sheet?.meta && (!sheet.meta.patch || sheet.meta.patch===patch))
      return snapshot(patch,{...sheet.meta,prices:sheet.currency,omens:sheet.omens,bones:sheet.bones}).provenance;
    return {patch,league:null,prices_as_of:null,snapshot_id:null};
  },[engine,found]);
  const result = useMemo(()=>{
    if (!solvedReq || (!plan && !alternatives && !('kind' in solvedReq && solvedReq.kind==='lab' && markov))) return null;
    const value = {...source, effort:markovEffort, bound:markov?.applicable ? markov.bound:null,
      converged:markov?.applicable ? markov.converged:null,
      search_complete:!(plan?.truncated || alternatives?.truncated || markov?.stoppedEarly),
      request:solvedReq,plan,alternatives,markov};
    return {...value,result_id:digest(value)};
  },[source,markovEffort,solvedReq,plan,alternatives,markov]);
  const id = result?.result_id;
  useEffect(()=>{
    const url = new URL(location.href);
    if (id) url.searchParams.set('result',id);
    else url.searchParams.delete('result');
    history.replaceState(null,'',url);
  },[id]);
  const state = {outdated: !!result && craft.outdated,workspace:{...ws,lab:{...ws.lab,pinned:[...ws.lab.pinned],fractured:[...ws.lab.fractured]}},
    input:screen(ws,toExcludedKeys(exclusions)),lang:language(),effort,exclusions,
    basis:'craftFound' in craft && craft.craftFound?'found':'trade',result_id:id??null};
  const costs = plan?.frontier.map(p=>p.expected).filter(Number.isFinite);
  const cheapest = costs?.length ? Math.min(...costs):null;
  const budget = alternatives?.rows?.find(r=>r.isTarget);
  return <>
    {result && craft.outdated && <strong className="stale-values">Previous result · inputs changed</strong>}
    {result && !found && <div className="spending" data-testid="spending">
      {cheapest!==null && <span>Fixed restart<b title={String(cheapest)} data-exact={cheapest}>≈ <Digits value={cheapest.toFixed(3)}/> ex</b></span>}
      {markov?.applicable && markov.feasible && Number.isFinite(markov.expectedCost) && <span>Adaptive policy<b title={String(markov.expectedCost)} data-exact={markov.expectedCost}>
        <span className="estimate-sign">{result.bound==='upper'?'≤':result.bound==='lower'?'≥':'≈'}</span><Digits value={result.bound==='exact'?markov.expectedCost.toFixed(3):markov.expectedCost}/> ex</b></span>}
      {budget && <span>Budget chance · original goal<b title={serialize([budget.inBudget,budget.inBudgetMax])}>
        {budget.exact?'≈'+(budget.inBudget*100).toFixed(2):(Math.floor(budget.inBudget*10000)/100)+'–'+(Math.ceil(budget.inBudgetMax*10000)/100)}%</b></span>}
    </div>}
    {result && markov?.applicable && <small className="solver-note">Web uses policy iteration and chat uses value iteration. MDP estimates may differ slightly.</small>}
    <div data-outdated={!!result && craft.outdated} className="handoff" data-testid="workspace" data-state={serialize(state)} data-result-id={id}>
    <details name="handoff">
      <summary data-testid="handoff-toggle">Export · JSON</summary>
      <div className="exchange">
        <button data-testid="export-link" onClick={()=>{void (async () => {
            try { await navigator.clipboard.writeText(location.href); setCopyNote("Copied"); }
            catch { setCopyNote("Allow clipboard access and retry."); }
          })()}}>Copy share URL</button>
        <button data-testid="export-trade" onClick={e=>{
          const link = document.querySelector<HTMLElement>('#craft-pane-0 a[href*="trade"]');
          if (!link) { setCopyNote('Trade unavailable. Check the league and targets.'); return; }
          link.click();
          e.currentTarget.closest('details')?.removeAttribute('open');
        }} disabled={!('targets' in craft) || !craft.targets.length || found}>Trade search</button>
        {copyNote && <small role="status">{copyNote}</small>}
        <Copy value={state} state />
        {result && <Copy value={result} />}
        <textarea data-testid="paste-state" aria-label="State JSON" placeholder="State JSON" value={raw}
          onChange={e=>{setRaw(e.target.value);setError(false)}} />
        <button data-testid="restore-state" disabled={!raw.trim()} onClick={e=>{
          try {
            restore(raw,engine.data);
            setRaw('');
            e.currentTarget.closest('details')?.removeAttribute('open');
          } catch { setError(true); }
        }}>Restore state</button>
        {error && <p role="alert">Invalid state. Paste a complete state JSON for this patch.</p>}
      </div>
    </details>
    {result && <div data-testid="result-meta" data-snapshot-id={source.snapshot_id} data-patch={source.patch}
      data-league={source.league??'unknown'} data-prices-as-of={source.prices_as_of??'unknown'}
      data-effort={markovEffort} data-bound={result.bound??'unknown'} data-converged={String(result.converged)}
      data-search-complete={result.search_complete} data-result-id={id}>
      {!result.search_complete && <strong>Partial search · optimality unknown</strong>}
      {result.converged===false && <strong>Not converged</strong>}
      <details name="handoff">
        <summary>Calculation details · {markovEffort} · {result.bound??'Unknown'}</summary>
        <div className="exchange">
          <span>Snapshot · {source.snapshot_id??'Unknown'}</span>
          <span>Result ID · {id}</span>
          <span>{result.search_complete?'Search complete':'Partial search · optimality unknown'} · {result.converged===null?'Unknown':result.converged?'Converged':'Not converged'}</span>
          {!found && cheapest!==null && <span>Fixed plans · {cheapest.toFixed(3)} ex · Unrounded {cheapest} ex</span>}
          {!found && markov?.applicable && markov.feasible && <span>MDP · Policy iteration · {result.bound==='upper'?'≤':result.bound==='lower'?'≥':''}{markov.expectedCost.toFixed(3)} ex · Unrounded {markov.expectedCost} ex</span>}
          <pre>{serialize(solvedReq)}</pre>
        </div>
      </details>
    </div>}
  </div></>;
}
