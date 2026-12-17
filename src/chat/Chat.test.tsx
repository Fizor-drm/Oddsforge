import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it, vi, afterEach } from 'vitest';
import { optimize } from '../lib/engine';
import { indexPrices } from '../../packages/optimizer/src/cost';
import { call, now, data, file, input } from '../../packages/craft-service/src/__fixtures__/comparison';
import { ResultCard } from './ResultCard';
import Chat from './Chat';
import { screen as setup } from './context';
import { defaultWorkspace } from '../lib/workspace';

afterEach(() => { vi.unstubAllGlobals(); });

it('AC05/06/11/15/16/17 shows raw engine values, bounds, provenance and warnings outside prose', () => {
  const value = { ...call('craft_prices', {}, now), ok: true as const, input: {}, search_complete: false,
    warnings: ['MISSING_PRICE','COST_PERCENTILES_INEXACT'], result: {
      expected_cost_ex: null, probability_within_budget: { lower: 0.12456789, upper: 0.45 },
      cost_percentiles_ex: { p50: 10.234567891, p95: null }, can_finish_exactly: false,
      mdp: { bound: 'upper', converged: false, expected_cost_ex: 7.622011543109875 },
    } };
  render(<ResultCard name="craft_plan" value={value} />);
  const card = screen.getByRole('article');
  for (const term of ['craft_plan',value.executed_at,value.patch,value.league,value.prices_as_of,'Estimated weights',
    'Partial search','Not converged','upper bound','Unknown','0.12456789','0.45','10.234567891','7.622011543109875',
    'MISSING_PRICE','COST_PERCENTILES_INEXACT','Do not assume empty slots']) {
    if (term) expect(card).toHaveTextContent(term);
  }
});
it('explains partial bounds and unresolved items in Japanese without altering codes', () => {
  const previous = document.documentElement.lang;
  document.documentElement.lang = 'ja';
  try {
    const value = { ...call('craft_prices', {}, now), ok: true as const, input: {}, search_complete: false,
      warnings: ['MISSING_PRICE'], result: { mdp: { bound: 'upper', converged: false, expected_cost_ex: 7.622011543109875 } } };
    const {rerender} = render(<ResultCard name="craft_plan" value={value} />);
    const card = screen.getByRole('article');
    for (const term of ['部分結果','未収束','上限のみ','MISSING_PRICE','価格が不足','7.622011543109875']) {
      expect(card).toHaveTextContent(term);
    }
    rerender(<ResultCard name="craft_from_item" value={{...value,ok:false,error:{
      code:'UNRESOLVED_ITEM',field:'item',message:'Unknown modifier',suggestions:[],retryable:false,
    }}} />);
    expect(card).toHaveTextContent('UNRESOLVED_ITEM');
    expect(card).toHaveTextContent('未解決のモッド');
    expect(screen.getByText('Unknown modifier').closest('details')).not.toHaveAttribute('open');
    expect(screen.getByText('原文を表示')).toBeVisible();
  } finally { document.documentElement.lang = previous; }
});

it('keeps zero budgets, OR slots and pins without unrelated screen data', () => {
  const ws = defaultWorkspace();
  const lab = { ...ws.lab, pinned: new Set(['x']), budget: '0', targets: [{ modId: 'x', tierDisplay: 3, slot: 1 }] };
  expect(setup({ ...ws, mode: 'plan', lab }, [])).toMatchObject({
    budget_ex: 0, targets: [{ mod_id: 'x', tier_display: 3, slot: 1 }], pinned_ids: ['x'] });
});
it('separates untrusted explanation from cards and shows shared context', async () => {
  const value = call('craft_prices', {}, now);
  const events = [{ type: 'result', name: 'craft_prices', value }, { type: 'answer', text: '<img src=x> fake 999' }];
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(events.map(e => JSON.stringify(e)).join('\n')+'\n')));
  render(<Chat open />);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'prices' } });
  fireEvent.click(screen.getByText('Ask AI'));
  expect(await screen.findByText(/fake 999/)).toBeVisible();
  expect(screen.getByText('Screen shared')).toBeVisible();
  expect(screen.queryByRole('img')).toBeNull();
  expect(within(screen.getByRole('article')).queryByText(/fake 999/)).toBeNull();
});

it('AC01 renders every cost and chance in the Web frontier from the same snapshot', () => {
  const targets = input.targets.map(({ mod_id }) => ({ modId: mod_id, tierDisplay: data.mods.get(mod_id)!.tiers.length }));
  const web = optimize({ data, prices: indexPrices(file) }, input.base, input.ilvl, targets);
  const value = call('craft_plan', { ...input, budget_ex: 50 }, now);
  expect(web.frontier.length).toBeGreaterThan(0);
  expect(value).toMatchObject({ ok: true, result: { frontier: web.frontier.map(p => ({
    expected_cost_ex: p.expected, success_probability_per_attempt: p.probability,
  })) } });
  const { container } = render(<ResultCard name="craft_plan" value={value} />);
  const metrics = Array.from(container.querySelectorAll('dd'), el => el.textContent);
  for (const plan of web.frontier) {
    expect(metrics).toContain(String(plan.expected));
    expect(metrics).toContain(String(plan.probability));
  }
});
