import { expect, it, vi } from 'vitest';
import { createExecutor } from '../../mcp/src/runtime.ts';
import { file, input as goal, call, now } from '../../craft-service/src/__fixtures__/comparison.ts';
import { settings } from './config.ts';
import { turn } from './turn.ts';
import type { Event } from './events.ts';

const question = { question: 'この目標で予算50exなら？', context: goal, history: [] };
const config = settings({});
const plan = { ...goal, budget_ex: 50 };
const answer = { choices: [{ message: { content: 'See cards' } }] };
function calls(...args: object[]) {
  return { choices: [{ message: { tool_calls: args.map((a,i) => ({ type: 'function', id: String(i),
    function: { name: 'craft_plan', arguments: JSON.stringify(a) } })) } }] };
}
it('AC01 sends nine schemas and the actual Web regression frontier through a Worker', async () => {
  const ask = vi.fn().mockResolvedValueOnce(calls(plan)).mockResolvedValue(answer);
  const events: Event[] = [];
  const run = createExecutor(call, file, { upstream_commit: '0'.repeat(40), synced_at: now.toISOString() });
  await turn(question, config, ask, new AbortController().signal, e => events.push(e), run);
  expect(ask.mock.calls[0]?.[1]).toHaveLength(9);
  expect(JSON.stringify(ask.mock.calls[0]?.[0])).toContain(goal.base);
  expect(events[0]).toEqual({ type: 'running', text: 'craft_plan' });
  const reference = call('craft_plan', plan, now);
  if (!reference.ok) throw new Error(reference.error.message);
  expect(events[1]).toMatchObject({ type: 'result', value: { ok: true,
    result: { frontier: reference.result.frontier } } });
  expect(events[2]).toEqual({ type: 'answer', text: 'See cards' });
});
it('counts requested calls, suppresses duplicates, and forces a tool-free summary', async () => {
  expect(config).toMatchObject({ calls: 12, millis: 120000 });
  const ask = vi.fn().mockResolvedValueOnce(calls(plan, { budget_ex: 50, ...goal }, goal)).mockResolvedValue(answer);
  const run = vi.fn().mockResolvedValue(call('craft_prices', {}, now));
  await turn(question, { ...config, calls: 2 }, ask, new AbortController().signal, vi.fn(), run);
  expect(run).toHaveBeenCalledTimes(1);
  expect(ask.mock.calls[1]?.[1]).toEqual([]);
});
it('AC05 limits a deep solve to remaining computation time, even inside one batch', async () => {
  const ask = vi.fn().mockResolvedValueOnce(calls({ ...goal, effort: 'deep' }, plan)).mockResolvedValue(answer);
  const run = vi.fn().mockResolvedValue(call('craft_prices', {}, now));
  const clock = vi.fn().mockReturnValueOnce(100).mockReturnValue(600);
  await turn(question, { ...config, millis: 500 }, ask, new AbortController().signal, vi.fn(), run, clock);
  expect(run).toHaveBeenCalledTimes(1);
  expect(run.mock.calls[0]?.[1]).toMatchObject({ effort: 'deep', max_millis: 500 });
  expect(ask.mock.calls[1]?.[1]).toEqual([]);
});
it('passes cancellation into the running job and never requests another reply', async () => {
  const controller = new AbortController();
  const ask = vi.fn().mockResolvedValue(calls(goal));
  const run = vi.fn((_name: string, _args: unknown, signal: AbortSignal) => {
    controller.abort();
    signal.throwIfAborted();
    return Promise.resolve(call('craft_prices', {}, now));
  });
  await expect(turn(question, config, ask, controller.signal, vi.fn(), run)).rejects.toMatchObject({ name: 'AbortError' });
  expect(ask).toHaveBeenCalledTimes(1);
});

it('returns plan steps to the model for re-evaluation, preserving the remaining time and snapshot', async () => {
  const events: Event[] = [];
  const run = createExecutor(call, file, { upstream_commit: '0'.repeat(40), synced_at: now.toISOString() });
  const ask = vi.fn().mockResolvedValueOnce(calls(plan)).mockImplementationOnce((messages: object[]) => {
    const last = messages[messages.length - 1] as { content: string };
    const { result } = JSON.parse(last.content) as { result: { frontier: { steps: object[] }[] } };
    const args = { base: goal.base, ilvl: goal.ilvl, budget_ex: 50, steps: result.frontier[0]!.steps };
    return Promise.resolve({ choices: [{ message: { tool_calls: [{ type: 'function', id: 'verify',
      function: { name: 'craft_evaluate', arguments: JSON.stringify(args) } }] } }] });
  }).mockResolvedValue(answer);
  const clock = vi.fn().mockReturnValueOnce(0).mockReturnValue(1200);
  await turn(question, config, ask, new AbortController().signal, e => events.push(e), run, clock);
  const [first, second] = events.filter(e => e.type === 'result');
  if (!first?.value.ok || !second?.value.ok) throw new Error('Missing plan or evaluation');
  const frontier = first.value.result.frontier as { expected_cost_ex: number; success_probability_per_attempt: number }[];
  const original = frontier[0]!;
  expect(second.value).toMatchObject({ snapshot_id: first.value.snapshot_id, input: { max_millis: 118800 },
    result: { expected_cost_ex: original.expected_cost_ex, success_probability_per_attempt: original.success_probability_per_attempt } });
});
