/** @jsxImportSource @/i18n */
import ProjectHistory from './ProjectHistory';
import { ProjectItem } from './ProjectItem';
import { Handoff } from './Handoff';
import { useEffect, useState, type ReactNode } from 'react';
import { priceBasis, type Engine } from '../../lib/engine';

export function Source({ engine, found }: { engine: Engine; found?: boolean }) {
  const meta = priceBasis(engine);
  return <span className="forge-source">
    <span>Patch {engine.data.patch ?? meta.patch ?? '—'}</span>
    {found ? <span>Found · scarcity weights</span> : <>
      <span>{meta.league ?? 'Unknown league'}</span>
      <span>Prices {meta.asOf ?? 'unknown'}{meta.estimated && ' · estimated'}</span>
    </>}
  </span>;
}

const titles = ['Item & targets', 'Mod pool', 'Results'];
const marks = [
  'M12 2 3 7v10l9 5 9-5V7L12 2ZM3 7l9 5 9-5M12 12v10M8 5l9 5',
  'M3 7l9-5 9 5-9 5-9-5ZM3 12l9 5 9-5M3 17l9 5 9-5',
  'M3 20h18M6 16v-4m6 4V5m6 11V9',
];
export default function Workbench({ item, pool, results, engine, found, progress, craft }: {
  craft: Parameters<typeof Handoff>[0]["craft"]; item: ReactNode; pool: ReactNode; results: ReactNode; engine: Engine; found?: boolean; progress?: ReactNode;
}) {
  const [active, setActive] = useState(0);
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest?.('input,textarea,select,[contenteditable]')) return;
      const input = document.querySelector<HTMLInputElement>('.forge-pool input');
      if (input?.offsetParent) { e.preventDefault(); input.focus(); }
    }
    document.addEventListener('keydown', shortcut);
    return () => document.removeEventListener('keydown', shortcut);
  }, []);
  return <>
    <nav className="forge-jump" aria-label="Craft sections">
      {titles.map((label,i) => <button key={label} aria-pressed={active === i} onClick={() => {
        setActive(i);
        document.getElementById('craft-pane-' + i)?.scrollIntoView({ block: 'start', behavior: 'instant' });
      }}>{label}</button>)}
    </nav>
    {progress && <div className="forge-progress"><span>Updating · previous results remain visible</span>{progress}</div>}
    <div className="workbench">
      {[item, pool, results].map((content,i) => <section className="forge-pane" key={i} id={'craft-pane-' + i} aria-label={titles[i]}>
        {i===1 && <div className="forge-title">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path d={marks[i]} /></svg>
          <h2>{titles[i]}</h2>
          {i === 1 && <small>Weights are estimates</small>}
        </div>}
        {i===2 && <><ProjectHistory craft={craft}/><h2 className="ledger-bar">Spending</h2></>}
        {i === 2 && <Source engine={engine} found={found} />}
        {i === 2 && <Handoff engine={engine} craft={craft} found={found} />}
        <div className="forge-scroll">{i===0 && <ProjectItem craft={craft}/>}{content}</div>
      </section>)}
    </div>
  </>;
}
