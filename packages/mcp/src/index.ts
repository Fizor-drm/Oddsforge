import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { loadShippedPatch, SHIPPED_PATCH_DIR } from '../../engine/src/loadPatch.ts';
import type { PricesFile } from '../../optimizer/src/cost.ts';
import { createService, schemas } from '../../craft-service/src/service.ts';

const read = (file: string): unknown => JSON.parse(readFileSync(join(SHIPPED_PATCH_DIR, file), 'utf8'));
const call = createService({ data: loadShippedPatch(SHIPPED_PATCH_DIR), essences: read('essences.json') },
  read('prices.json') as PricesFile);
const descriptions = {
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
server.setRequestHandler(CallToolRequestSchema, ({ params }) => {
  const result = call(params.name, params.arguments ?? {}, new Date());
  return { isError: !result.ok, structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
});
await server.connect(new StdioServerTransport());
