import { z } from 'zod';

export function settings(env = process.env) {
  const positive = z.coerce.number().int().positive();
  return {
    enabled: env.ODDS_CHAT === '1',
    url: (env.ODDS_URL || 'http://localhost:8317/v1').replace(/\/+$/, ''),
    key: env.ODDS_KEY ?? '',
    model: env.ODDS_MODEL || '',
    calls: positive.max(100).parse(env.ODDS_CALLS ?? 12),
    millis: positive.max(3600000).parse(env.ODDS_MILLIS ?? 120000),
  };
}
export type Settings = ReturnType<typeof settings>;

export class ConnectionError extends Error {}

export function provider(config: Settings, request = fetch) {
  async function json(path: string, signal: AbortSignal, body?: object): Promise<unknown> {
    const res = await request(config.url + path, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]), redirect: 'error',
      headers: { 'Content-Type': 'application/json', ...(config.key && { Authorization: 'Bearer ' + config.key }) },
      ...(body && { method: 'POST', body: JSON.stringify(body) }),
    });
    if (!res.ok || !res.body) {
      await res.body?.cancel();
      throw new ConnectionError('Provider returned HTTP ' + String(res.status));
    }
    let output = '';
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    try {
      for (;;) {
        const { value, done } = await reader.read() as { value?: Uint8Array; done: boolean };
        if (done) break;
        output += decoder.decode(value, { stream: true });
        if (output.length > 262144) throw new ConnectionError('Provider reply too large');
      }
    } finally { await reader.cancel(); }
    if ([config.key, config.url].some(value => value && output.includes(value)))
      throw new ConnectionError('Provider returned private configuration');
    return JSON.parse(output + decoder.decode());
  }
  let model = config.model;
  return async (messages: object[], tools: object[], signal: AbortSignal) => {
    if (!model) {
      const list = z.object({ data: z.array(z.object({ id: z.string().min(1) })).min(1) });
      model = list.parse(await json('/models', signal)).data[0]!.id;
    }
    const response = await json('/chat/completions', signal, { model, messages, stream: false,
      ...(tools.length && { tools, tool_choice: 'auto' }) });
    // The top-level model is normal provider metadata. Never forward echoes in a message.
    const choices = z.object({ choices: z.unknown() }).parse(response);
    if (JSON.stringify(choices).includes(model)) throw new ConnectionError('Provider returned private configuration');
    return choices;
  };
}
