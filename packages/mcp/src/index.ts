import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import type { PricesFile } from '../../optimizer/src/cost.ts';
import { createJobs } from './jobs.ts';
import { syncSchema } from '../../craft-service/src/contracts.ts';
import { computations, createService, schemas } from '../../craft-service/src/service.ts';

const read = (file: string): unknown => JSON.parse(readFileSync(join(SHIPPED_PATCH_DIR, file), 'utf8'));
const sync = syncSchema.parse(JSON.parse(readFileSync(new URL('../../../upstream-sync.json', import.meta.url), 'utf8')));
const prices = read('prices.json') as PricesFile;
const call = createService({ data: loadShippedPatch(SHIPPED_PATCH_DIR), essences: read('essences.json') },
  prices, sync);
const jobs = createJobs(call, prices, sync);
const descriptions = {
  craft_alternatives: 'Compare the requested goal with nearby goals by chance within budget. Pin any member to lock its OR slot. Fixed costs exclude bases.',
  craft_buy_vs_craft: 'Compare priced listings against crafting from white. Each needs an item or English item_text matching base and ilvl. Check bounds and per-listing errors.',
  craft_plan: 'Pareto plans from white. Equal slot numbers are alternatives. Fixed costs exclude bases. Deep includes adaptive MDP by default. Exclude exact price keys.',
  craft_evaluate: 'Evaluate fixed steps from white. Pass plan steps unchanged with the same base, level, runes and budget. Display tier 1 is best.',
  craft_from_item: 'Supply item or English item_text. base_cost_ex rebuys the same state. Supply buy_price_ex and sell_price_ex for comparisons. Budget tests expected spend.',
  craft_search: 'Find English base, mod, currency, essence and omen names. Use IDs for subsequent calls.',
  craft_mod_pool: 'List prefixes and suffixes by base and item level. T1 is best. Weights are estimates.',
  craft_prices: 'Read exalt-equivalent prices. Optional keys select listings; overrides apply only to this call.',
  craft_parse_item: 'Parse English clipboard text. Unresolved or ambiguous affixes are not free slots.',
};
const tools = Object.entries(schemas).map(([name, schema]): Tool => ({
  name, description: descriptions[name as keyof typeof descriptions], annotations: { readOnlyHint: true, openWorldHint: false },
  inputSchema: z.toJSONSchema(schema, { io: 'input', target: 'draft-7' }) as Tool['inputSchema'],
}));
// Low-level dispatch lets validation failures carry the same provenance as successful calls.
// eslint-disable-next-line @typescript-eslint/no-deprecated -- McpServer rejects arguments before our handler.
const server = new Server({ name: 'Oddsforge', version: '1.2.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
  const args = params.arguments ?? {};
  const now = new Date();
  const result = Object.hasOwn(computations, params.name)
    ? await jobs.run(params.name as keyof typeof computations, args, now, signal)
    : call(params.name, args, now);
  return { isError: !result.ok, structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
});
await server.connect(new StdioServerTransport());
