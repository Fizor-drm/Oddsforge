/** @jsxImportSource @/i18n */
import { useLayoutEffect, useRef, useState } from 'react';
import { getWorkspace, setWorkspace, useWorkspace, type Workspace } from '../../lib/workspace';
import { useExclusions,setExclusions,type Exclusions } from '../../lib/currencyPrefs';
import { setEffort,useEffort } from '../../lib/searchEffort';
import { translate } from '../../i18n/locale';
import type { Project } from './ProjectItem';

interface Frame {ws:Workspace; exclusions:Exclusions; effort:string; found:boolean}
type Entry = {frame:Frame; text:string; detail:string; kind:string};
function description(frame:Frame) {
  const {lab,item,mode} = frame.ws;
  const targets = mode==='plan'?lab.targets:item.target;
  const rows = mode==='plan'?targets:[...item.prefixes,...item.suffixes,...targets];
  return rows.map(t=>t.modId.split('/').pop()+' T'+t.tierDisplay).join(' · ');
}
export default function ProjectHistory({craft}:{craft:Project}) {
  const ws = useWorkspace();
  const effort = useEffort();
  const exclusions = useExclusions();
  const found = 'craftFound' in craft && craft.craftFound;
  const frame = {ws,effort,exclusions,found};
  const plan = 'result' in craft ? craft.result : craft.subPlan ? craft.plan:null;
  const [log,setLog] = useState(()=>({frame,previous:[] as Frame[],entries:[] as Entry[],plan}));
  const ledger = useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const list = ledger.current;
    if (list) list.scrollTop = list.scrollHeight;
  },[log.entries]);
  const last = log.frame;
  const changed = last.ws!==ws || last.effort!==effort || last.exclusions!==exclusions || last.found!==found;
  if(changed || log.plan!==plan) {
    const entries = [...log.entries];
    if(changed) {
      const state = ws.mode==='plan'?ws.lab:ws.item;
      entries.push({frame,kind:'edit',text:description(last)!==description(frame)?'Target change':'Settings change',
        detail:JSON.stringify({...state,effort,exclusions},(_,v:unknown)=>v instanceof Set?[...v]:v)});
    }
    if(plan && log.plan!==plan) {
      entries.push({frame,kind:'solve',text:plan.frontier.length?'Calculation completed':'No fixed plan',detail:JSON.stringify(craft.solvedReq)});
      const first = plan.frontier[0];
      for(const step of first?.steps??[]) entries.push({frame,kind:'step',text:step.n+' · '+step.label,
        detail:JSON.stringify(step)});
    }
    setLog({frame,previous:changed?[...log.previous,last].slice(-40):log.previous,entries:entries.slice(-100),plan});
  }
  const undo = () => {
    const before = log.previous.at(-1);
    if(!before || getWorkspace()!==ws) return;
    setWorkspace(before.ws);
    setExclusions(before.exclusions);
    setEffort(before.effort);
    window.dispatchEvent(new CustomEvent('forge-restore',{detail:before.found?'found':'trade'}));
    setLog({...log,frame:before,previous:log.previous.slice(0,-1),
      entries:[...log.entries,{frame:before,kind:'undo',text:'Undo edit',detail:description(before)}]});
  };
  return <div className="journal">
    <h2 className="ledger-bar">History <button data-testid="undo" disabled={!log.previous.length} onClick={undo}>↶ Undo</button></h2>
    <div className="ledger-entries" ref={ledger}>
      <div className="start-line">Starting state · {craft.baseId} · iLv {craft.level}</div>
      {log.entries.map((e,i)=><details key={i} data-event={e.kind}>
        <summary><span>{e.kind==='step'?e.text.split(' · ').map(translate).join(' · '):translate(e.text)}
          {e.kind==='edit' && ' · '+(description(e.frame)||e.frame.ws.lab.baseId)}
        </span></summary>
        <pre>{e.detail}</pre>
      </details>)}
    </div>
  </div>;
}
