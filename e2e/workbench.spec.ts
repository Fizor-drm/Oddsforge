import { once } from 'node:events';
import { localServer } from '../packages/chat/src/server.ts';
import { provider,settings } from '../packages/chat/src/config.ts';
import { test, expect } from '@playwright/test';

const s = Buffer.from(JSON.stringify({v:1,m:'p',l:{b:'Boots_dex_int',lv:82,t:[['MovementVelocity',6],['IncreasedLife',9],['FireResistance',8]],f:[],p:[],bg:'50',bc:'0'},i:{b:'',lv:82,r:'r',px:[],sx:[],sm:'c',t:[]}})).toString('base64url');

test.use({permissions:['clipboard-read','clipboard-write'],viewport:{width:1440,height:900}});

test('Japanese workbench · engine values, stable identity, JSON, mobile and language',async ({page})=>{
  await page.goto('/?s='+s);
  const meta = page.getByTestId('result-meta');
  await expect(meta).toHaveAttribute('data-bound','exact');
  await expect(meta).toHaveAttribute('data-search-complete','true');
  await expect(meta).toHaveAttribute('data-snapshot-id',/^sha256:/);
  await expect(page.getByTestId('language')).toHaveValue('ja');
  await expect(page.getByTestId('budget')).toHaveAccessibleName(/予算/);
  await expect(page.getByText('重みは推定値です')).toBeVisible();
  await expect(page.getByTestId('base-variant')).toHaveValue('Boots_dex_int');
  const id = await meta.getAttribute('data-result-id');
  expect(new URL(page.url()).searchParams.get('result')).toBe(id);
  await page.getByTestId('handoff-toggle').click();
  await page.getByTestId('copy-result').click();
  const read = () => page.evaluate(()=>navigator.clipboard.readText());
  const result = JSON.parse(await read()) as {result_id:string;plan:{frontier:{expected:number}[]};markov:{expectedCost:number}};
  expect(result.result_id).toBe(id);
  expect(Math.min(...result.plan.frontier.map(p=>p.expected))).toBeCloseTo(9.598,3);
  // The existing Web policy solver differs from the service's value iteration (7.6220115431).
  expect(result.markov.expectedCost).toBeCloseTo(7.6169360363,7);
  await page.getByTestId('copy-state').click();
  const raw = await read();
  await page.keyboard.press('Escape');
  await page.getByTestId('budget').fill('0');
  await expect(meta).not.toHaveAttribute('data-result-id',id!);
  await page.getByTestId('handoff-toggle').click();
  await page.getByTestId('paste-state').fill(raw);
  await page.getByTestId('restore-state').click();
  await expect(page.getByTestId('budget')).toHaveValue('50');
  await expect(meta).toHaveAttribute('data-result-id',id!);
  await expect(page.locator('footer')).toBeInViewport();
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  if (process.env.ODDS_SHOTS) await page.screenshot({path:'../desktop.png'});
  await page.setViewportSize({width:390,height:844});
  for (const label of ['アイテムと目標','モッドプール','計算結果']) {
    await page.getByRole('button',{name:label,exact:true}).click();
    if(process.env.ODDS_SHOTS) console.log(await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>392).map(e=>[e.tagName,e.getAttribute('class'),e.textContent?.slice(0,18)]).slice(0,12)));
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    if (label==='計算結果' && process.env.ODDS_SHOTS) await page.screenshot({path:'../mobile.png'});
  }
  await page.getByTestId('language').selectOption('en');
  await expect(page.getByTestId('budget')).toHaveAccessibleName(/Budget/);
  await page.reload();
  await expect(page.getByTestId('language')).toHaveValue('en');
  await expect(page.getByTestId('budget')).toHaveValue('50');
});

test('Both languages find the same modifier, keyboard adds it and URL restores pins and exclusions', async ({page})=>{
  await page.goto('/');
  await page.getByTestId('base-category').selectOption('Boots');
  await page.getByTestId('base-variant').selectOption('Boots_dex_int');
  const search = page.getByTestId('mod-search');
  await page.getByTestId('base-variant').blur();
  await page.keyboard.press('/');
  await expect(search).toBeFocused();
  const key = 'Boots_dex_int/MovementVelocity';
  const add = page.getByTestId('add-'+key);
  for (const term of ['Movement Speed','移動スピード']) {
    await search.fill(term);
    await expect(add).toBeVisible();
  }
  await search.press('ArrowDown');
  await expect(add).toBeFocused();
  await page.keyboard.press('Enter');
  const pin = page.getByTestId('pin-'+key);
  await pin.click();
  await page.getByTestId('currency-toggle').click();
  await page.getByTestId('exclude-chaos').check();
  await page.getByTestId('effort').selectOption('quick');
  await expect(page.getByTestId('result-meta')).toHaveAttribute('data-effort','quick');
  const url = page.url();
  await page.evaluate(()=>localStorage.clear());
  await page.goto('about:blank');
  await page.goto(url);
  await expect(pin).toHaveAttribute('aria-pressed','true');
  await page.getByTestId('currency-toggle').click();
  await expect(page.getByTestId('exclude-chaos')).toBeChecked();
  await expect(page.getByTestId('effort')).toHaveValue('quick');
});

test('Chat preserves service values and history while applying a goal to the UI',async ({page})=>{
  const config = settings({ODDS_CHAT:'1',ODDS_KEY:'fixture',ODDS_MODEL:'fixture'});
  const base = 'Boots_dex_int';
  const args = {base,ilvl:82,budget_ex:50,include_mdp:true,effort:'standard',
    targets:['MovementVelocity','IncreasedLife','FireResistance'].map(key=>({mod_id:base+'/'+key}))};
  let step = 0;
  const server = localServer(config,provider(config,async ()=>{
    const message = step++===0 ? {tool_calls:[{id:'p',type:'function',function:{name:'craft_plan',arguments:JSON.stringify(args)}}]}
      : {content:'移動スピード・最大ライフ・火耐性を目標に比較しました。固定手順と状況に応じて選ぶ方策では、やり直す条件が異なります。右の計算結果で期待コストと予算内の成功率を確認してください。重みは推定値です。'};
    return Response.json({choices:[{message}]});
  }));
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    const address=server.address();
    if(!address || typeof address==='string') throw new Error();
    await page.goto('http://127.0.0.1:'+address.port+'/?s='+s);
    await expect(page.getByTestId('result-meta')).toBeVisible();
    await page.getByTestId('chat-toggle').click();
    await page.getByTestId('share-context').check();
    await page.getByTestId('chat-question').fill('この目標を予算50exで作るなら？');
    await page.getByTestId('chat-send').click();
    const card = page.getByTestId('chat-result');
    await expect(card).toContainText('7.622011543');
    await expect(card).toContainText('9.5981575');
    await expect(card).toContainText('COST_PERCENTILES_INEXACT');
    await expect(page.getByTestId('tool-history')).toHaveAttribute('data-calls','["craft_plan"]');
    await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
    if (process.env.ODDS_SHOTS) await page.screenshot({path:'../chat.png'});
    await page.getByTestId('budget').fill('20');
    await page.getByTestId('apply-card').click();
    await expect(page.getByTestId('budget')).toHaveValue('50');
    await expect(card).toContainText('include_mdp');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('chat-toggle')).toHaveAttribute('aria-expanded','false');
  } finally {server.close(); server.closeAllConnections();}
});
