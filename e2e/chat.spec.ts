import { test, expect } from '@playwright/test';
import { once } from 'node:events';
import { localServer } from '../packages/chat/src/server.ts';
import { provider, settings } from '../packages/chat/src/config.ts';

test('local-only chat protects the key, streams results, cancels and leaves the Lab usable offline', async ({ page, request }) => {
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'AI chat' })).toHaveCount(0);
  const key = 'never-display-canary-823';
  const config = settings({ ODDS_CHAT: '1', ODDS_KEY: key, ODDS_MODEL: 'mock-model' });
  let calls = 0;
  let authorized = false;
  const cancelled = Promise.withResolvers<void>();
  const ask = provider(config, async (_, init) => {
    authorized = new Headers(init?.headers).get('authorization') === 'Bearer ' + key;
    calls++;
    if (calls === 3) {
      await new Promise<void>(resolve => init?.signal?.addEventListener('abort', () => {
        cancelled.resolve();
        resolve();
      }));
    }
    if (calls >= 4) return new Response(key, { status: 401 });
    const message = calls === 1 ? { tool_calls: [{ id: 'p', type: 'function',
      function: { name: 'craft_prices', arguments: '{"keys":["absent"]}' } }] } : { content: 'Check the card' };
    return Response.json({ choices: [{ message }] });
  });
  const server = localServer(config, ask);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error();
    const url = 'http://127.0.0.1:' + address.port;
    expect((await request.post(url + '/api/chat', { data: { question: 'x' }, headers: { Origin: 'https://example.org' } })).status()).toBe(403);
    const logs: string[] = [];
    page.on('console', msg => logs.push(msg.text()));
    await page.goto(url + '/?lang=en');
    await page.getByRole('button', { name: 'AI chat' }).click();
    async function askQuestion() {
      await page.getByLabel('Crafting question').fill('price?');
      await page.getByRole('button', { name: 'Ask AI' }).click();
    }
    await askQuestion();
    await expect(page.getByText('Check the card')).toBeVisible();
    expect(authorized).toBe(true);
    await expect(page.locator('.of-card .of-warning').first()).toContainText('MISSING_PRICE');
    const waiting = page.waitForResponse(url + '/api/chat');
    await askQuestion();
    await waiting;
    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await cancelled.promise;
    const failed = page.waitForResponse(url + '/api/chat').then(response=>response.text());
    await askQuestion();
    await expect(page.getByText(/HTTP 401/)).toBeVisible();
    expect([await failed, await page.content(), ...logs].join('')).not.toContain(key);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('chat-toggle')).toHaveAttribute('aria-expanded','false');
    await page.getByRole('button', { name: /^Add / }).first().click();
    await page.getByRole('button', { name: 'Find plans' }).click();
    await expect(page.getByText(/True expected cost|checked [\d,]+ plans?/).first()).toBeVisible();
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
