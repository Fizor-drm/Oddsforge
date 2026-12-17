/** @jsxImportSource @/i18n */
import { AffixTabs, poolKeys } from './TierTable';
import React from 'react';
import { Card } from '../../components/ui/card';
import { Button } from '../../components/ui/button';
import { SearchEffort } from './SearchEffort';
import { InfoTip } from '../../components/ui/info-tip';
import RunePicker from './RunePicker';
import CurrencyExclusions from './CurrencyExclusions';
import { BaseLookup } from "./BaseLookup";
import BaseSelect, { BaseOddsHint } from './BaseSelect';
import ModColumn from './ModColumn';
import { selectCls } from './ui';
import type { LabCraft } from './useLabCraft';

/** The Plan tab's first card: the base, what the craft may spend, the Compute button, and the mod picker. */
const LabSetup: React.FC<{ lab: LabCraft }> = ({ lab }) => {
  const {
    bases, baseId, changeBase, level, setLevel, budget, setBudget, fractured, baseCost, setBaseCost,
    category, runes, setRunes, share, targets, reset, result, compute, canCompute, computing, runErr, outcome, craftFound,
  } = lab;
  return (
    <Card className="p-4 space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <BaseSelect bases={bases} value={baseId} onChange={changeBase} />
        <label className="flex flex-col gap-1">
          <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Item level</span>
          <input
            data-testid="item-level" type="number" min={1} max={100} value={level}
            onChange={(e) => setLevel(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
            className={`${selectCls} w-24`}
          />
        </label>
        {/* Budget and Base cost are typed in exalts, and a craft counted in what drops reads neither
            (`jobFor`): a field that does nothing is not shown. They come back with the trade market. */}
        {!craftFound && (
          <div className="flex flex-col gap-1">
            {/* The ⓘ sits outside the <label>, so the field's name stays "Budget (ex, optional)". */}
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <label htmlFor="lab-budget">Budget <span className="font-normal normal-case opacity-70">(ex, optional)</span></label>
              <InfoTip label="About Budget">
                What you're willing to spend, in Exalted-Orb equivalents. Adds a panel showing the closest items
                this much money can actually finish.
              </InfoTip>
            </span>
            <input
              data-testid="budget" id="lab-budget" type="number" min={0} step="any" value={budget} placeholder="50 ex"
              onChange={(e) => setBudget(e.target.value)}
              className={`${selectCls} w-28`}
            />
          </div>
        )}
        {/* Only a from-WHITE craft can start over, so this is the one place the number means
            anything — a carved base is an item you hold and the planner may not bin it. */}
        {fractured.size === 0 && !craftFound && (
          <div className="flex flex-col gap-1">
            {/* The ⓘ sits outside the <label>, so the field's name stays "Base cost (ex, optional)". */}
            <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <label htmlFor="lab-base-cost">Base cost <span className="font-normal normal-case opacity-70">(ex, optional)</span></label>
              <InfoTip label="About Base cost">
                What another white base costs you. At 0 the planner will bin a nearly-finished item rather than pay
                to fix it — right if bases are free, wrong if they aren't.
              </InfoTip>
            </span>
            <input
              id="lab-base-cost" type="number" min={0} step="any" value={baseCost} placeholder="0"
              onChange={(e) => setBaseCost(e.target.value)}
              className={`${selectCls} w-28`}
            />
          </div>
        )}
        {/* A line of its own (basis-full) between the base's fields and the runes. */}
        <BaseOddsHint bases={bases} value={baseId} />
        <RunePicker category={category} value={runes} onChange={setRunes} />
        <SearchEffort />
        <div className="flex-1" />
        <Button variant="outline" onClick={() => void share()} disabled={targets.length === 0} size="lg" title="Copy a link that reproduces this workspace">
          Copy link
        </Button>
        <Button variant="outline" onClick={reset} disabled={targets.length === 0 && !result} size="lg">
          Reset
        </Button>
        <Button data-testid="solve" onClick={() => compute()} disabled={!canCompute} size="lg">
          Find plans
        </Button>
      </div>

      <BaseLookup craft={lab} />
      <CurrencyExclusions />



      {/* The one place a finished solve is announced. `polite` so it waits for a pause rather than
          interrupting, and it lives outside the conditional above so the region exists before the
          text lands — a live region inserted together with its content is often not announced. */}
      <p className="sr-only" role="status" aria-live="polite">
        {computing ? '' : runErr ? `Could not compute: ${runErr}` : outcome}
      </p>

    </Card>
  );
};

export function LabPool({ lab }: { lab: LabCraft }) {
  const { search, setSearch, filtered, counts, spare, limits, offerSpare, spareBlock, addSpare,
    blockFor, pickTier, onPickTier, addTarget, togglePinned, data } = lab;
  const [source, setSource] = React.useState('');
  const pool = { data, source, togglePinned, lab };
  return (
      <div className="forge-pool" onKeyDown={poolKeys}>
        <div className="forge-filter">
        <select data-testid="source-filter" aria-label="Filter by source" className={selectCls} value={source} onChange={e => setSource(e.target.value)}>
          <option value="">All sources</option>
          {[...new Set([...lab.modById.values()].map(m => m.source))].map(s =>
            <option key={s} value={s}>{s}</option>)}
        </select>
        <label htmlFor="lab-mod-search" className="sr-only">Search modifiers to add as targets</label>
        <input
          data-testid="mod-search" id="lab-mod-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search modifiers to add as targets…"
          className={`${selectCls} w-full mb-2`}
        />
        </div>
        {/* Stacks on a phone. A bare `flex` kept both columns side by side at every width, so
            on a narrow screen each got half of it and the mod text was crushed to nothing. */}
        <AffixTabs>
          <ModColumn {...pool}
            title="Prefixes" side="prefix" list={filtered.prefixes}
            count={counts.prefix + spare.prefixes} cap={limits.prefixes}
            {...(offerSpare && !source ? { spare: { block: spareBlock('prefix'), onAdd: () => addSpare('prefix') } } : {})}
            blockFor={blockFor} pickTier={pickTier} onPickTier={onPickTier} onAdd={addTarget}
          />
          <ModColumn {...pool}
            title="Suffixes" side="suffix" list={filtered.suffixes}
            count={counts.suffix + spare.suffixes} cap={limits.suffixes}
            {...(offerSpare && !source ? { spare: { block: spareBlock('suffix'), onAdd: () => addSpare('suffix') } } : {})}
            blockFor={blockFor} pickTier={pickTier} onPickTier={onPickTier} onAdd={addTarget}
          />
        </AffixTabs>
      </div>
  );
}

export default LabSetup;
