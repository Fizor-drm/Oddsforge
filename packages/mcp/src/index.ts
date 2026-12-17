import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { execute } from './shipped.ts';
import { tools as definitions } from './runtime.ts';

const tools = definitions as Tool[];
// Low-level dispatch lets validation failures carry the same provenance as successful calls.
// eslint-disable-next-line @typescript-eslint/no-deprecated -- McpServer rejects arguments before our handler.
const server = new Server({ name: 'Oddsforge', version: '1.2.0' }, { capabilities: { tools: {} } });
server.setRequestHandler(ListToolsRequestSchema, () => ({ tools }));
server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
  const result = await execute(params.name, params.arguments ?? {}, signal);
  return { isError: !result.ok, structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }] };
});
await server.connect(new StdioServerTransport());
