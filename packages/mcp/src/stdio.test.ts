import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { readResultSchema } from '../../craft-service/src/contracts.ts';
import { SHIPPED_PATCH } from '../../engine/src/loadPatch.ts';

it('AC02/04/11/17/24/27: real stdio discovery, calls, structured failures and isolation', async () => {
  const client = new Client({ name: 'contract', version: '1' });
  const transport = new StdioClientTransport({ command: process.execPath, args: ['packages/mcp/src/index.ts'] });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    expect(tools.map(t => t.name).sort()).toEqual(['craft_alternatives', 'craft_buy_vs_craft',
      'craft_evaluate', 'craft_from_item', 'craft_mod_pool', 'craft_parse_item', 'craft_plan', 'craft_prices', 'craft_search']);
    expect(tools.every(t => t.annotations?.readOnlyHint && t.inputSchema.additionalProperties === false)).toBe(true);
    async function call(name: string, args: Record<string, unknown>) {
      const response = await client.callTool({ name, arguments: args });
      const body = readResultSchema.parse(response.structuredContent);
      expect(body).toMatchObject({ patch: SHIPPED_PATCH, prices_precision: 'date', league: expect.any(String),
        snapshot_id: expect.stringMatching(/^sha256:[a-f0-9]{64}$/), weights_source: expect.stringContaining('estimates') });
      expect(response.isError).toBe(!body.ok);
      expect(response.content).toEqual([{ type: 'text', text: JSON.stringify(response.structuredContent) }]);
      return body;
    }
    const base = 'Boots_dex_int';
    const targets = ['MovementVelocity', 'IncreasedLife', 'FireResistance'].map(m => ({ mod_id: base + '/' + m }));
    const plan = await call('craft_plan', { base, ilvl: 82, targets });
    expect(plan).toMatchObject({ ok: true, upstream_sync: { synced_at: expect.any(String) }, result: { mdp: null } });
    if (!plan.ok || !Array.isArray(plan.result.frontier)) throw new Error('Expected a frontier');
    const first = plan.result.frontier[0];
    if (!first || typeof first !== 'object' || !('steps' in first)) throw new Error('Expected plan steps');
    expect(await call('craft_evaluate', { base, ilvl: 82, steps: first.steps }))
      .toMatchObject({ ok: true, snapshot_id: plan.snapshot_id, result: first });
    expect(await call('craft_from_item', { targets, item: { base, ilvl: 82, rarity: 'rare',
      mods: targets.map(t => ({ ...t, tier_display: 1 })) } })).toMatchObject({ result: { decision: 'completed' } });
    const item = { base, ilvl: 82, rarity: 'rare', mods: targets.map(t => ({ ...t, tier_display: 1 })) };
    expect(await call('craft_alternatives', { base, ilvl: 82, targets, budget_ex: 0, item }))
      .toMatchObject({ ok: true, snapshot_id: plan.snapshot_id, result: { frontier: [{ original: true, expected_cost_ex: 0 }] } });
    expect(await call('craft_buy_vs_craft', { base, ilvl: 82, targets, candidates: [{ id: 'done', price_ex: 2, item }] }))
      .toMatchObject({ ok: true, snapshot_id: plan.snapshot_id, result: { candidates: [{ id: 'done', expected_total_ex: 2 }] } });
    const search = await call('craft_search', { query: ' movement speed ', kind: 'mod', base: 'Boots', ilvl: 82 });
    expect(search).toMatchObject({ ok: true, input: { query: 'movement speed' }, result: { results: expect.any(Array) } });
    expect(await call('craft_mod_pool', { base: 'Rings', ilvl: 82, limit: 1 })).toMatchObject({ ok: true, result: { next_offset: 1 } });
    expect(await call('craft_mod_pool', { base: 'Rings', ilvl: 82, mod_id: 'Rings/FireResistanc' })).toMatchObject({
      ok: false, error: { code: 'UNKNOWN_MOD', suggestions: expect.arrayContaining([{ mod_id: 'Rings/FireResistance' }]) } });
    expect(await call('craft_search', { query: '', extra: 1 })).toMatchObject({ ok: false, error: { retryable: false } });
    const overridden = await call('craft_prices', { keys: ['exalt', 'absent'], overrides: { currency: { exalt: 0 } } });
    expect(overridden).toMatchObject({ ok: true, overrides: ['currency.exalt'], result: { prices_ex: { exalt: 0 }, missing: ['absent'] } });
    expect(overridden.snapshot_id).not.toBe(search.snapshot_id);
    expect(await call('craft_prices', {})).toMatchObject({ ok: true, snapshot_id: search.snapshot_id, overrides: [] });
    expect(await call('craft_parse_item', { item_text: 'レアリティ: レア' })).toMatchObject({ ok: false, error: { code: 'UNSUPPORTED_LOCALE' } });
    expect(await call('craft_parse_item', { item_text: 'Rarity: Rare\nKraken Crest\nMasked Greathelm\n--------\nItem Level: 81\n--------\nUnknown effect\n+219 to Armour (fractured)' })).toMatchObject({
      ok: true, result: { unresolved: ['Unknown effect'], can_finish_exactly: false, fractured: true } });
  } finally {
    await client.close();
  }
});
