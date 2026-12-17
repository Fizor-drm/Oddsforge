import { execute } from '../../mcp/src/shipped.ts';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { ConnectionError, provider, type Settings } from './config.ts';
import type { Event } from './events.ts';
import { input, turn } from './turn.ts';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.webp': 'image/webp', '.wasm': 'application/wasm',
};
export function localServer(config: Settings, ask = provider(config), root = join(import.meta.dirname, '../../../dist')) {
  let active = 0;
  return createServer((req, res) => {
    const host = '127.0.0.1:' + String(req.socket.localPort);
    const end = (status: number) => { res.writeHead(status).end(); };
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'");
    if (req.headers.host !== host) { end(403); return; }
    const path = req.url?.split('?')[0] ?? '';
    async function handle() {
      if (req.method === 'GET') {
        if (path.startsWith('/_vercel/insights/')) { end(204); return; }
        const file = path === '/' ? '/index.html' : path;
        const mime = types[extname(file)];
        if (!mime || !/^\/[\w./-]+$/.test(file) || file.includes('..')) { end(404); return; }
        const body = await readFile(join(root, file));
        res.setHeader('Content-Type', mime);
        res.end(config.enabled && file === '/index.html'
          ? body.toString().replace('</head>', '<meta name="odds-chat" content="local"></head>') : body);
        return;
      }
      if (!config.enabled || path !== '/api/chat' || req.method !== 'POST') { end(404); return; }
      if (req.headers.origin !== 'http://' + host || req.headers['content-type'] !== 'application/json') { end(403); return; }
      let raw = '';
      req.setEncoding('utf8');
      for await (const part of req) {
        raw += String(part);
        if (raw.length > 65536) { end(413); return; }
      }
      const data = input.parse(JSON.parse(raw));
      if (active >= 2) { end(429); return; }
      const controller = new AbortController();
      res.on('close', () => { controller.abort(); });
      res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
      res.flushHeaders();
      const emit = (event: Event) => {
        const json = JSON.stringify(event);
        if ([config.key, config.url, config.model].some(s => s && json.includes(s))) {
          res.write(JSON.stringify({ type: 'error', text: 'Private configuration withheld.' }) + '\n');
          controller.abort();
          return;
        }
        res.write(json + '\n');
      };
      active++;
      try {
        await turn(data, config, ask, controller.signal, emit, execute);
      } catch (error) {
        if (!controller.signal.aborted) emit({ type: 'error', text:
          (error instanceof ConnectionError ? error.message : 'Cannot connect to the provider or read its reply') +
          '. Check CLIProxyAPI and .env.chat, then restart. See README → Local AI chat.' });
      } finally { active--; res.end(); }
    }
    void handle().catch(() => {
      if (!res.headersSent) end(req.method === 'GET' ? 404 : 400);
      else res.end();
    });
  });
}
