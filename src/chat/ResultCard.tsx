/** @jsxImportSource @/i18n */
import { useState } from 'react';
import { EngineMessage } from '../features/engine/EngineMessage';
import { Copy } from '../features/engine/Handoff';
import { applyInput } from './apply';
import { digest } from '../lib/handoff';
import { language, localTime, translate } from '../i18n/locale';
import type { Response } from '../../packages/craft-service/src/service';

type Row = Record<string, unknown>;
const object = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const labels: Record<string, string> = {
  decision: 'Decision', comparison: 'Comparison', strategy_model: 'Strategy', base_cost_ex: 'Base (ex)',
  base_cost_included: 'Base included', price_ex: 'Purchase (ex)', expected_cost_ex: 'Expected cost (ex)',
  expected_attempts: 'Expected attempts', success_probability_per_attempt: 'Success per attempt',
  probability_within_budget: 'Within budget', cost_percentiles_ex: 'Percentiles (ex)',
  craft_total_ex: 'Craft total (ex)', budget_ex: 'Budget (ex)', next_action: 'Next action',
  within_expected_budget: 'Within expected budget', craft_within_expected_budget: 'Craft within expected budget',
  changes: 'Goal changes', can_finish_exactly: 'Exact finish available',
};
function display(v: unknown): string {
  if (v === null) return translate('Unknown');
  if (Array.isArray(v)) return v.map(display).join(' / ') || 'None';
  if (object(v)) return Object.entries(v).map(([k,x]) => translate(k) + ' ' + display(x)).join(' · ');
  return typeof v === 'string' || typeof v === 'boolean' ? translate(String(v)) : JSON.stringify(v);
}

function Metrics({ row, title }: { row: Row; title: string }) {
  const fields = Object.entries(row).filter(([key]) => Object.prototype.hasOwnProperty.call(labels, key) || key.endsWith('_ex'));
  const warnings = new Set(Array.isArray(row.warnings) ? row.warnings.map(String) : []);
  if (row.search_complete === false) warnings.add('Partial search · optimality unknown');
  if (row.converged === false) warnings.add('Not converged');
  if (row.can_finish_exactly === false) warnings.add('Exact finish unavailable. Do not assume empty slots.');
  const errors=[row.white_error,row.error].filter(object);
  for(const error of [row.white_error,row.error]) if(error && !object(error)) warnings.add(display(error));
  if (row.pending || row.white_pending) warnings.add('Pending');
  if (row.bound === 'upper' || row.bound === 'lower') warnings.add(row.bound + ' bound only');
  if (row.feasible === false) warnings.add('Infeasible');
  const children = ['mdp','white_mdp','finish'].filter(k => object(row[k]));
  return <>
    {errors.map((error,i)=><div className="of-warning" key={i}><EngineMessage code={typeof error.code==='string'?error.code:undefined} message={typeof error.message==='string'?error.message:JSON.stringify(error)}/></div>)}
    {(fields.length > 0 || warnings.size > 0) && <section>
      <strong>{title}</strong>
      {row.bound === 'exact' && <span> · exact bound</span>}
      {warnings.size > 0 && <p className="of-warning">{[...warnings].map(w => language() === 'ja' && /^[A-Z_]+$/.test(w) && translate(w) !== w
        ? translate(w) + ' (' + w + ')' : translate(w)).join(' · ')}</p>}
      <dl>{fields.map(([k,v]) => <div key={k}><dt>{labels[k] ?? k.replace(/_/g,' ')}</dt>
        <dd>{k === 'next_action' && v === null && row.decision === 'completed' ? 'None' : display(v)}</dd></div>)}</dl>
      {Array.isArray(row.steps) && <details><summary>Crafting steps</summary>
        <ol>{row.steps.map((step,i) => <li key={i}>{i+1} · {display(step)}</li>)}</ol>
      </details>}
    </section>}
    {children.map(k => <Metrics key={k} row={row[k] as Row} title={k === 'white_mdp' ? 'From white' : k === 'finish' ? 'Finish' : 'Adaptive MDP'} />)}
    {['frontier','candidates'].map(k => Array.isArray(row[k]) && row[k].filter(object).map((child,i) =>
      <Metrics key={k+i} row={child} title={child.id != null ? display(child.id) : child.original ? 'Original goal' : 'Plan ' + (i+1)} />))}
  </>;
}

export function ResultCard({ name, value: v }: { name: string; value: Response }) {
  const [applied,setApplied] = useState<string[]|null>(null);
  const [failed,setFailed] = useState(false);
  const input = v.ok && object(v.input) ? v.input:null;
  const adaptive = v.ok && (v.result.mdp || v.result.white_mdp || v.result.strategy_model==='adaptive_mdp' || v.result.candidates);
  const effort = typeof input?.effort==='string'?input.effort:'—';
  return <article className="of-card" data-testid="chat-result" data-tool={name}
    data-result-id={digest(v)} data-patch={v.patch} data-league={v.league??'unknown'}
    data-prices-as-of={v.prices_as_of??'unknown'} data-snapshot-id={v.snapshot_id}
    data-bound={v.bound??'unknown'} data-effort={effort} data-converged={String(v.converged)}
    data-search-complete={v.search_complete}>
    <strong>{name}</strong> <time dateTime={v.executed_at}>{localTime(v.executed_at)}</time>
    <p>Patch {v.patch} · {v.league ?? 'Unknown league'} · Prices {v.prices_as_of ?? 'unknown'} {v.prices_estimated && '(estimated)'}</p>
    <p>Estimated weights · {v.weights_source}{v.assumed_weights && ' · Assumed weights'}</p>
    {!!adaptive && <p className="solver-note">Web uses policy iteration and chat uses value iteration. MDP estimates may differ slightly.</p>}
    <details><summary>Calculation details · {effort} · {v.bound??'Unknown'}</summary>
      {!!adaptive && <p>MDP · Value iteration</p>}
      <p>Snapshot · {v.snapshot_id}</p>
      <p>{v.search_complete?'Search complete':'Partial search · optimality unknown'} · {v.converged===null?'Unknown':v.converged?'Converged':'Not converged'}</p>
    </details>
    <Copy value={v} />
    {input && (input.base || input.item || input.item_text) != null && <button data-testid="apply-card" onClick={()=>{ void (async ()=>{
      try { setApplied(await applyInput(input)); setFailed(false); }
      catch { setFailed(true); }
    })(); }}>Apply to workbench</button>}
    {failed ? <p role="alert">Cannot restore this item. Check the base, level and unresolved mods.</p>
      : applied && <p role="status">Applied · recalculating with web settings. <span>Web settings differ from tool limits.</span> {applied.length>0 && <span>Not applied · {applied.join(', ')}</span>}</p>}
    <Metrics title="Engine" row={{ warnings: v.warnings, search_complete: v.search_complete, converged: v.converged }} />
    {v.ok ? <Metrics title="Result" row={v.result} /> : <div className="of-warning"><EngineMessage message={v.error.message} code={v.error.code}/></div>}
    <details open={v.ok && !('strategy_model' in v.result || 'frontier' in v.result || 'white_mdp' in v.result)}>
      <summary>Full engine response</summary><pre>{JSON.stringify(v,null,2)}</pre>
    </details>
  </article>;
}
