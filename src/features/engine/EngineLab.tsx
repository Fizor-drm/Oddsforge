/** @jsxImportSource @/i18n */
import { EngineMessage } from "./EngineMessage";
import { applyPreferences, preferences } from '../../lib/handoff';
import { useExclusions } from '../../lib/currencyPrefs';
import { useEffort } from '../../lib/searchEffort';
import { translate, language } from '../../i18n/locale';
import React, { Suspense, lazy, useEffect } from 'react';
import { Card } from '../../components/ui/card';
import { Spinner } from '../../components/ui/spinner';
import { decodeWorkspace, getWorkspace, renamedNote, setWorkspace, useMode, useWorkspace, shareUrl } from '../../lib/workspace';
import { toast } from 'sonner';
import StreamerGear, { DEFAULT_ROUTES, type GearRoutes } from './StreamerGear';
import ItemActions from './ItemActions';
import WorkerBlockedNotice from './WorkerBlockedNotice';
// Lazy, like the guide: the Tablets tab brings its own data (weights, trade ids, the curated list) and
// a player who never opens it should not download them.
const TabletsTab = lazy(() => import('../tablets/TabletsTab'));
import UserGuide from './UserGuide';
import { createPortal } from 'react-dom';
import Workbench, { Source } from './Workbench';
import SolveProgress from './SolveProgress';
import LabSetup, { LabPool } from './LabSetup';
import LabTargets from './LabTargets';
import ExampleCrafts from './ExampleCrafts';
import LabResults from './LabResults';
import { FOCUS_RING } from './ui';
import { useDefaultBase, useEngine } from './useEngine';
import { useLabCraft } from './useLabCraft';

/**
 * The app's one view: the tab bar, and whichever tab is open.
 *
 * It also owns the Plan tab's state (`useLabCraft`), because this component never unmounts — see there.
 */
const EngineLab: React.FC = () => {
  const { engine, loadErr, blocked } = useEngine(useDefaultBase('lab'));
  const blockedNotice = blocked ? <WorkerBlockedNotice message={blocked} /> : null;
  const data = engine?.data ?? null;
  const lab = useLabCraft(engine);
  const [mode, setMode] = useMode();
  const { forgetStarter } = lab;
  // A craft sent here from Streamer gear is priced on the trade market, whatever the Lab held before.
  const gearRoutes: GearRoutes = { ...DEFAULT_ROUTES, scratch: (goal) => { forgetStarter(); DEFAULT_ROUTES.scratch(goal); } };

  const incoming = React.useRef(new URLSearchParams(window.location.search).get('s'));
  // A shared link wins over whatever was saved locally — you clicked it expecting to see that item —
  // but never silently: the previous workspace is snapshotted so the toast can put it back.
  useEffect(() => {
    if (!data) return; // ids can only be validated once the patch data is loaded
    const payload = incoming.current;
    incoming.current = null;
    if (!payload) return;
    // Consume the incoming payload once. Subsequent edits replace it with the live workspace.
    const url = new URL(window.location.href);
    url.searchParams.delete('s');
    window.history.replaceState(null, '', url);
    const decoded = decodeWorkspace(payload, data);
    if (!decoded) {
      toast.error('That link could not be read', { description: 'It looks truncated or is from a newer version.' });
      return;
    }
    const previous = getWorkspace();
    setWorkspace(decoded.workspace);
    // A link carries no price basis: what it opens is priced on the trade market.
    const q = url.searchParams;
    let settings;
    try {
      settings = preferences.safeParse({lang:language(), effort:q.get('effort'),
        basis:q.get('basis'), exclusions:JSON.parse(q.get('exclude') ?? 'null') as unknown});
    } catch { /* old links carry no preferences */ }
    if (settings?.success) applyPreferences(settings.data);
    else forgetStarter();
    const missing = decoded.dropped.length;
    const note = renamedNote(decoded.renamed, data);
    toast.success(translate('Loaded from link'), {
      description: [
        // "mods" was wrong: `dropped` can also hold a base id this build doesn't have. Counting a base
        // as a mod sends the reader looking for a missing modifier that was never the problem.
        missing > 0 ? `${missing} entr${missing === 1 ? 'y' : 'ies'} in the link aren’t part of this build and were left out.` : '',
        note,
      ].filter(Boolean).join(' ') || undefined,
      action: { label: translate('Undo'), onClick: () => setWorkspace(previous) },
    });
  }, [data, forgetStarter]);

  const ws = useWorkspace();
  const exclusions = useExclusions();
  const effort = useEffort();
  const found = lab.craftFound;
  useEffect(() => {
    if (!data || getWorkspace() !== ws) return;
    const current = new URL(shareUrl(ws));
    current.searchParams.set('effort',effort);
    current.searchParams.set('basis',found ? 'found':'trade');
    current.searchParams.set('exclude',JSON.stringify(exclusions));
    if (ws.mode !== 'plan' && ws.mode !== 'item') current.searchParams.delete('result');
    const url = current.href + window.location.hash;
    if (window.location.href !== url) window.history.replaceState(null, '', url);
  }, [ws, data, effort, exclusions, found]);

  if (loadErr) {
    return (
      <>
        {blockedNotice}
        <Card className="p-6">
          <p className="text-destructive font-medium">Failed to load engine data</p>
          <div className="text-sm text-muted-foreground mt-1"><EngineMessage message={loadErr}/></div>
        </Card>
      </>
    );
  }
  if (!data) {
    return (
      <>
      {blockedNotice}
      <div className="flex items-center gap-3 p-8 text-muted-foreground">
        {/* The label is WRAPPED, and there is no bare text node beside the spinner — `gap-3`
              supplies the space that a literal one used to. Chrome and Edge translate a page by
              REPLACING each text node with a <font> element of their own. React still holds a
              reference to the text node it rendered, so when the data lands and this whole block is
              swapped for the app, `removeChild` is handed a node that is no longer a child and the
              boundary takes the page down. Reported from production 2026-09-04 by an Edge/zh-CN
              reader; the text inside an element gets rewritten in place instead, and the element
              React removes is still there. */}
        <Spinner /><span>Loading patch data…</span>
      </div>
      </>
    );
  }

  const tabCls = (active: boolean) =>
    `px-3 py-1.5 rounded ${active ? 'bg-background shadow-sm font-medium' : 'text-muted-foreground hover:text-foreground'}`;

  const meta = document.getElementById('forge-meta');
  return (
    <div className="forge-lab">
      {meta && engine && createPortal(<Source engine={engine} />, meta)}
      {blockedNotice}
      <div className="forge-nav">
      <UserGuide />

      <div className="inline-flex rounded-md border border-border bg-muted/40 p-0.5 text-sm">
        <button
          className={`${tabCls(mode === 'plan')} ${FOCUS_RING}`}
          data-testid="mode-plan" onClick={() => setMode('plan')}
          aria-pressed={mode === 'plan'}
        >
          Plan from scratch
        </button>
        <button
          className={`${tabCls(mode === 'item')} ${FOCUS_RING}`}
          data-testid="mode-item" onClick={() => setMode('item')}
          aria-pressed={mode === 'item'}
        >
          I have an item
        </button>
        {/* A tablet is crafted with the same orbs and nothing else on this screen applies to it — no
            item level, no runes, no essences — so it gets its own tab rather than a fourth shape for
            these controls to take. */}
        <button
          className={`${tabCls(mode === 'tablets')} ${FOCUS_RING}`}
          data-testid="mode-tablets" onClick={() => setMode('tablets')}
          aria-pressed={mode === 'tablets'}
        >
          Tablets{' '}
          {/* Shipped 2026-09-23: new enough that a returning player should notice it is there. */}
          <span className="ml-1 rounded-full bg-emerald-500/20 px-1.5 py-px align-middle text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-300">
            New
          </span>
        </button>
        {/* Browsing gear is not crafting, so it gets its own tab rather than a third panel stacked
            above the Item tab's pickers. Picking an item there lands on `I have an item`. */}
        <button
          className={`${tabCls(mode === 'gear')} ${FOCUS_RING}`}
          data-testid="mode-gear" onClick={() => setMode('gear')}
          aria-pressed={mode === 'gear'}
        >
          Streamer gear
          {/* Marked BETA because it ships unfinished, on purpose: a few streamers, a weekly
              snapshot (refresh-streamers.yml), and reads that are approximate in named places (Sanctified rolls). The
              word is visible text, so it is also in the button's accessible name — a screen reader
              hears the same caveat a sighted player sees. */}
          <span className="ml-1.5 rounded border border-amber-500/50 bg-amber-500/10 px-1 py-px align-middle text-[9px] font-semibold uppercase tracking-wider text-amber-300">
            Beta
          </span>
        </button>
      </div>

      </div>
      {mode === 'item' ? <ItemActions />
        : mode === 'tablets' ? <Suspense fallback={<Spinner />}><TabletsTab /></Suspense>
        : mode === 'gear' ? <StreamerGear data={data} routes={gearRoutes} />
        : engine && <Workbench engine={engine} craft={lab} found={lab.foundResult}
          progress={lab.computing && <SolveProgress progress={lab.progress} onCancel={lab.cancel} />}
          item={<><LabSetup lab={lab} /><LabTargets lab={lab} /></>}
          pool={<LabPool lab={lab} />}
          results={<>
            <ExampleCrafts lab={lab} />
            {lab.targets.length > 0 && !lab.result && !lab.markov && !lab.computing && !lab.runErr &&
              <p className="forge-empty">Select Find plans to compare costs and chances for your targets.</p>}
            <LabResults lab={lab} />
          </>} />}
    </div>
  );
};

export default EngineLab;
