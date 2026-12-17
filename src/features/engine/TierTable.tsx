/** @jsxImportSource @/i18n */
import { useState } from 'react';
import type { Engine, EngineMod } from '../../lib/engine';

export type PoolData = Engine['data'] | null | undefined;

export function TierTable({ mod, data, disabled, onAdd }: {
  mod: EngineMod; data: PoolData; disabled: boolean; onAdd: (tier: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const raw = data?.mods.get(mod.id);
  return <details className="forge-tiers" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary aria-label={'Tiers · ' + mod.text} title="Show tier rolls and weights">{mod.tiers.length}</summary>
    {open && <table>
      <thead><tr><th>Tier</th><th>ilvl</th><th>Roll</th><th>Weight</th><th>Tags</th></tr></thead>
      <tbody>{mod.tiers.map(t => {
        const tier = raw?.tiers[raw.tiers.length - t.display];
        const unknown = tier?.weightSource?.startsWith('placeholder:');
        return <tr key={t.display} onClick={() => { if (!disabled) onAdd(t.display); }}>
          <td><button disabled={disabled} aria-label={mod.text + ' · T' + t.display}>T{t.display}</button></td>
          <td>{t.ilvl}</td><td>{t.values.join(' / ') || '—'}</td>
          <td title={tier?.weightSource}>{unknown ? '?' : tier?.weight ?? '—'}</td>
          <td>{raw?.tags.join(' · ') || '—'}</td>
        </tr>;
      })}</tbody>
    </table>}
  </details>;
}

export function poolKeys(e: React.KeyboardEvent<HTMLDivElement>) {
  if (e.nativeEvent.isComposing || !['ArrowDown','ArrowUp','Enter'].includes(e.key)) return;
  const input = e.currentTarget.querySelector('input');
  const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('details[open].forge-group [data-add]:enabled')];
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
