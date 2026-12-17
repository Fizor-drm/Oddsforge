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
  await expect(page.locator('.solver-note')).toContainText('方策反復法');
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
  const project = page.getByTestId('project-item');
  await expect(project.locator('.tier-badge')).toHaveText(['T6','T9','T8']);
  await expect(project).toContainText('目標 T1–T6');
  await expect(project.locator('.tally')).toHaveText('P2 S1 C0');
  await expect(page.locator('.ledger-entries')).toContainText('グレーターエッセンス');
  const fonts = await page.evaluate(async ()=>{
    await document.fonts.ready;
    const ctx=document.createElement('canvas').getContext('2d')!;
    ctx.font='16px Fontin';
    return {loaded:Array.from(document.fonts).filter(f=>f.family.includes('Fontin')).map(f=>f.status),
      digits:Array.from('0123456789',n=>ctx.measureText(n).width)};
  });
  const cells = await page.getByTestId('spending').locator('.digit-cell').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().width));
  expect(cells.length).toBeGreaterThan(4);
  expect(new Set(cells).size).toBe(1);
  if(fonts.loaded.length) expect(fonts.loaded).toEqual(['loaded','loaded']);
  if(process.env.ODDS_SHOTS) {
    const cdp=await page.context().newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const {root}=await cdp.send('DOM.getDocument');
    const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'.item-effect > span:last-child'});
    const used=(await cdp.send('CSS.getPlatformFontsForNode',{nodeId})).fonts;
    console.log(used);
    if (process.env.ODDS_POE2) {
      expect(used.some(f=>f.isCustomFont && f.postScriptName==='NotoSansCJKjp-Regular')).toBe(true);
      expect(used.some(f=>f.isCustomFont && f.familyName.includes('Fontin'))).toBe(true);
    }
    await cdp.detach();
    await page.screenshot({path:'../desktop.png'});
  }
  const key = 'Boots_dex_int/MovementVelocity';
  await page.getByTestId('tab-suffixes').click();
  await expect(page.getByTestId('tiers-'+key)).toBeHidden();
  await page.getByTestId('tab-prefixes').click();
  await page.getByTestId('tiers-'+key).click();
  const chosen = page.getByTestId('tier-'+key+'-6');
  await expect(chosen).toHaveAttribute('aria-pressed','true');
  if (process.env.ODDS_SHOTS) await page.screenshot({path:'../tiers.png'});
  await chosen.click();
  await expect(page.getByTestId('pin-'+key)).toHaveCount(0);
  await page.getByTestId('undo').click();
  await expect(page.getByTestId('pin-'+key)).toBeVisible();
  await page.getByTestId('tab-implicits').click();
  await expect(page.getByText(/暗黙モッドはこの計算/)).toBeVisible();
  await page.getByTestId('tab-all').click();
  await page.setViewportSize({width:390,height:844});
  for (const label of ['アイテムと目標','モッドプール','計算結果']) {
    await page.getByRole('button',{name:label,exact:true}).click();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    if(label==='アイテムと目標' && process.env.ODDS_SHOTS) await page.screenshot({path:'../mobile-item.png'});
    if (label==='計算結果' && process.env.ODDS_SHOTS) await page.screenshot({path:'../mobile.png'});
  }
  await page.getByTestId('language').selectOption('en');
  await expect(page.getByTestId('budget')).toHaveAccessibleName(/Budget/);
  await page.reload();
  await expect(page.getByTestId('language')).toHaveValue('en');
  await expect(page.getByTestId('budget')).toHaveValue('50');
});

test.describe('Item tiers',()=>{
  test.use({deviceScaleFactor:2});
  test('Held tiers show matching and missed goals independently of colour',async ({page})=>{
    const wire=JSON.parse(Buffer.from(s,'base64url').toString());
    wire.m='i';
    wire.i={b:'Boots_dex_int',lv:82,r:'r',px:[['MovementVelocity',2],['IncreasedLife',4]],sx:[['FireResistance',8]],sm:'p',
      t:[['MovementVelocity',3],['IncreasedLife',3],['FireResistance',8]]};
    await page.goto('/?s='+Buffer.from(JSON.stringify(wire)).toString('base64url'));
    const item=page.getByTestId('project-item');
    const badges=item.locator('.tier-badge');
    await expect(badges).toHaveText(['T2','T4','T8']);
    const sizes = await badges.evaluateAll(nodes=>nodes.map(n=>{
      const effect = n.closest('.item-effect')!.lastElementChild!;
      return {font:parseFloat(getComputedStyle(n).fontSize), text:parseFloat(getComputedStyle(effect).fontSize),
        height:n.getBoundingClientRect().height,line:parseFloat(getComputedStyle(effect).lineHeight)};
    }));
    for (const size of sizes) {
      expect(size.font).toBeLessThanOrEqual(size.text);
      expect(size.font).toBeGreaterThanOrEqual(12);
      expect(size.height).toBeLessThanOrEqual(size.line);
    }
    expect(await badges.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('data-grade-tier')))).toEqual(['gold','blue','silver']);
    await expect(item.locator('.tier-reading small')).toHaveText([/目標 T1–T3.*範囲内/,/目標 T1–T3.*範囲外/,/目標 T1–T8.*範囲内/]);
    if(process.env.ODDS_SHOTS) {
      await page.evaluate(()=>document.fonts.ready);
      await item.screenshot({path:'../item.png',scale:'device'});
    }
  });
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
    await expect(card.locator('.solver-note')).toContainText('価値反復法');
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

test('Named bases retain their art and implicit. Pasted items show the actual rare name and roll', async ({page})=>{
  await page.goto('/?lang=ja');
  const project=page.getByTestId('project-item');
  await expect(project).not.toContainText('未取得');
  const search=page.getByTestId('base-search');
  await page.locator('.base-lookup summary').click();
  await search.fill('Amber Amulet');
  await page.locator('.base-lookup button[data-base-name="Amber Amulet"]').click();
  await expect(project).toHaveAttribute('data-base-name','Amber Amulet');
  await page.reload();
  await expect(project).toContainText('琥珀のアミュレット');
  if(process.env.ODDS_POE2) {
    await expect(project.getByTestId('implicit')).toContainText('筋力 +10–15');
    await expect(project.locator('.inventory-slot')).toHaveAttribute('data-art','base');
  }
  await page.getByRole('button',{name:'手持ちから仕上げる'}).click();
  await page.getByRole('button',{name:/アイテムを貼り付け/}).click();
  await page.locator('#paste-item').fill(['Item Class: Amulets','Rarity: Rare','Kraken Crest','Amber Amulet','--------','Item Level: 82','--------','+87 to maximum Life','+32% to Fire Resistance'].join('\n'));
  for (const id of ['Amulets/IncreasedLife','Amulets/FireResistance']) {
    await page.locator('select').filter({has:page.locator('option[value="'+id+'"]')}).first().selectOption(id);
  }
  await page.getByRole('button',{name:'このアイテムを使用'}).click();
  await expect(project).toContainText('Kraken Crest');
  await expect(project).toContainText('琥珀のアミュレット');
  await expect(project).toContainText('最大ライフ +87 (80–99)');
  await expect(project).not.toContainText('未取得');
  await expect(project).toContainText('火耐性 +32 (31–35)%');
  if(process.env.ODDS_SHOTS) await project.screenshot({path:'../named-item.png'});
});
