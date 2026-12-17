import affixNames from './affixes.json';
import messages from './ja.json';
import names from './names.json';
import type { EngineMod } from '../lib/engineTypes';

const ui: Record<string,string> = messages;
const affixes: Record<string,string> = affixNames;
const game: Record<string,string> = names;
const key = 'poe2htc.language';
export function language() {
  return document.documentElement.lang === 'ja' ? 'ja' : 'en';
}
export function initLanguage() {
  const url = new URL(location.href);
  let value = url.searchParams.get('lang');
  try { value ??= localStorage.getItem(key); } catch { /* URL still works */ }
  setLanguage(value === 'en' ? 'en' : 'ja');
}
export function setLanguage(value: string) {
  document.documentElement.lang = value;
  try { localStorage.setItem(key, value); } catch { /* session only */ }
  const url = new URL(location.href);
  url.searchParams.set('lang',value);
  history.replaceState(null,'',url);
}
export function matchesMod(mod: EngineMod, query: string) {
  return mod.text.toLowerCase().includes(query) || !!game[mod.text]?.toLowerCase().includes(query);
}
export function tierText(mod: EngineMod, tier: number, en: string) {
  const jp = game[mod.text];
  if (language() !== 'ja' || !jp) return en;
  const values = mod.tiers.find(t => t.display === tier)?.values ?? [];
  let index = 0;
  return jp.replace(/#/g, () => values[index++] ?? '#');
}
const alias: Record<string,string> = {
  'Exalted Orbs':'Exalted Orb','Chaos Orbs':'Chaos Orb','Regal Orbs':'Regal Orb',
  'Orbs of Alchemy':'Orb of Alchemy','Orbs of Annulment':'Orb of Annulment',
  'Orbs of Transmutation':'Orb of Transmutation','Orbs of Augmentation':'Orb of Augmentation',
  Transmutation:'Orb of Transmutation', Augmentation:'Orb of Augmentation', transmute:'Orb of Transmutation', augment:'Orb of Augmentation',
  Transmute:'Orb of Transmutation', Augment:'Orb of Augmentation', Regal:'Regal Orb',
  Exalted:'Exalted Orb', Annulment:'Orb of Annulment', Exalt:'Exalted Orb', Annul:'Orb of Annulment', Alchemy:'Orb of Alchemy',
};
export const official = (s: string) => Object.prototype.hasOwnProperty.call(game, s) ? game[s] : game[alias[s] ?? ''];
const patterns: [RegExp,string][] = [
  [/^(\d+) plans? found\. Likeliest: (.+?) per attempt\. (\d+) budget alternatives? listed\.$/, '手順 $1 件。1回の最高成功率 $2。予算内の代替案 $3 件。'],
  [/^(\d+) plans? found\. Likeliest: (.+?) per attempt\.$/, '手順 $1 件。1回の最高成功率 $2。'],
  [/^(\d+) plans? found\. (\d+) budget alternatives? listed\.$/, '手順 $1 件。予算内の代替案 $2 件。'],
  [/^(\d+) blocked$/, '競合 $1 件'], [/^\+(\d+) junk$/, '不要モッド $1 個'],
  [/^\((\d+) states like this\)$/, '（同様の状態 $1 件）'],
  [/^\. Expected cost from here (.+)\.$/, '。ここからの期待費用 $1。'],
  [/^(.+) chance this moves you onward$/, '次に進む確率 $1'],
  [/^, (.+) chance of going backwards$/, '、後退する確率 $1'],
  [/^, (.+) chance it finishes the item$/, '、完成する確率 $1'],
  [/^, (.+) chance nothing changes and you play it again$/, '、変化がなく再試行する確率 $1'],
  [/^“(.+)” is not a base in the (.+) data\. It may be from a newer patch\.$/, '「$1」はパッチ $2 のベース一覧にありません。パッチを確認してください。'],
  [/^“(.+)” could be (.+) — pick the base by hand\.$/, '「$1」には複数の候補があります（$2）。ベースを選んでください。'],
  [/^(.+) is a Precursor Tablet — craft it on the Tablets tab\.$/, '$1 は石板タブでクラフトしてください。'],
  [/^(\d+) prefixes, (\d+) suffixes · replaces what’s on the tab$/, '接頭 $1 個・接尾 $2 個で現在のアイテムを置き換えます'],
  [/^(\d+) mods ready · (\d+) unanswered, left off$/, '確定モッド $1 個。未解決の $2 個は反映されません'],
  [/^(\d+) excluded$/, '$1 件を除外'],
  [/^Tiers · (.+)$/, 'ティア表・$1'],
  [/^Pin as non-negotiable: (.+)$/, '必須条件として固定・$1'],
  [/^Fractured on the base: (.+)$/, '破砕状態を切り替え・$1'],
  [/^asked at tier (\d+) or better$/, '目標 T$1 以上'],
  [/^can roll (.+)$/, '$1 を抽選可能'],
  [/^Target item \((\d+) mods?\)$/, '目標アイテム（$1 モッド）'],
  [/^Target item \((\d+) slots?, (\d+) mods?( named)?\)$/, '目標アイテム（$1 枠・$2 モッド）'],
  [/^Plan (\d+)$/, '手順 $1'], [/^Running (craft_\w+)$/, '$1 を実行中'],
  [/^prices (\d{4}-\d\d-\d\d)$/, '価格 $1'], [/^T(\d+) · any/, 'T$1・任意'],
  [/^(\d+) plans? found\./, '$1 件の手順が見つかりました。'],
  [/^Provider returned HTTP (\d+).*$/, '接続先が HTTP $1 を返しました。CLIProxyAPI の設定と認証を確認し、再起動してください。'],
  [/^Cannot connect to the provider.*$/, 'AI に接続できないか、応答を読み取れません。CLIProxyAPI の起動と .env.chat の設定を確認してください。'],
  [/^(\d+) mods?$/, '$1 モッド'], [/^(\d+) slots?$/, '$1 枠'],
  [/^(\d{4})-(\d\d)-(\d\d)$/, '$1年$2月$3日'],
  [/^Add and pin (.+)$/, '$1 を追加して固定'], [/^Select pinned target: (.+)$/, '$1 を追加して固定'],
  [/^Target tier for (.+)$/, '目標ティア・$1'], [/^Add (.+) at (.+)$/, '$1 を $2 で追加'],
  [/^Add (.+) to your item$/, '$1 を手持ちに追加'], [/^Remove (.+)$/, '$1 を削除'],
];
export function translate(text: string): string {
  if (language() !== 'ja' || !text.trim()) return text;
  const raw = text.trim();
  const key = raw.replace(/\s+/g,' ');
  const direct = official(raw) ?? (Object.prototype.hasOwnProperty.call(ui,key) ? ui[key] : undefined);
  if (direct !== undefined) return text.replace(raw, () => direct);
  const tier=raw.match(/^(T\d+)( · any)? · (.+?) · ilvl (\d+)(.*)$/);
  if(tier) return tier[1]+(tier[2]?'・任意':'')+' · '+(affixes[tier[3]!]??tier[3])+' · アイテムレベル '+tier[4]+tier[5];
  if(raw.includes('’') && official(raw.replace(/’/g,"'"))) return official(raw.replace(/’/g,"'"))!;
  if(raw.length<512 && raw.endsWith('.') && !raw.startsWith('.')) {
    const stem=raw.slice(0,-1);
    const converted=translate(stem);
    if(converted!==stem) return converted+'。';
  }
  if(/^(white base|rare|magic|\d+ mods?) · /.test(raw))return raw.split(' · ').map(translate).join(' · ');
  if(raw.startsWith('Best action: '))return ' 推奨操作・'+translate(raw.slice(13));
  if(raw.includes(' + ') && !raw.includes('#')) return raw.split(' + ').map(translate).join(' ＋ ');
  const aim = raw.match(/^aims for (.+)$/);
  if (aim) return '目標・' + (official(aim[1]!) ?? aim[1]);
  const grade = raw.match(/^(Greater|Normal|Lesser|desecrated)( · .*)$/);
  if (grade) return translate(grade[1]!) + grade[2];
  const orb = raw.match(/^(\w+) \((Greater|Perfect|Lesser)\)$/);
  if (orb) return official(orb[2] + ' ' + alias[orb[1]!]) ?? raw;
  for (const [pattern,format] of patterns) {
    if (pattern.test(raw)) return text.replace(raw, () => raw.replace(pattern,format));
  }
  return text;
}
export function localTime(iso: string) {
  if (language() !== 'ja' || !Number.isFinite(Date.parse(iso))) return iso;
  return new Intl.DateTimeFormat('ja-JP',{timeZone:'Asia/Tokyo',dateStyle:'medium',timeStyle:'medium'}).format(new Date(iso)) + ' JST';
}
