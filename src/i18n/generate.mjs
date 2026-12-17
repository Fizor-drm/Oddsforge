// Run from the repository root. The temporary DAT exports stay outside the checkout.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

const root = process.argv[2];
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const { patch } = read('data/shipped-patch.json');
const { mods } = read('data/patches/' + patch + '/mods.json');
const abyss = read('data/oddsforge/abyss.json');
if (abyss.source.patch === patch) {
  for (const [code, row] of Object.entries(abyss.additions)) {
    for (const base of row.bases) mods.push({id: base + '/Desecrated_' + code, text: row.text, tiers: [row]});
  }
}
const { items } = read('data/patches/' + patch + '/base_items.json');
const names = {};
const missing = {};
const counts = {};
const ja = s => /[\u3040-\u30ff\u3400-\u9fff]/.test(s);
function record(kind, rows) {
  const absent = [];
  for (const [id, english, japanese] of rows) {
    if (!japanese || !ja(japanese)) absent.push(id);
    else names[english] = japanese;
  }
  counts[kind] = { matched: rows.length - absent.length, total: rows.length };
  missing[kind] = absent;
}
function pairs(table) {
  const rows = lang => read(join(root, 'tables', lang, table + '.json'));
  const jp = new Map(rows('Japanese').map(x => [x.Id, x.Name]));
  return rows('English').map(x => [x.Id, x.Name, jp.get(x.Id)]);
}
const types = pairs('BaseItemTypes');
const byName = new Map(types.map(([,en,jp]) => [en,jp]));
const classes = new Map(pairs('ItemClasses').flatMap(([id,en,jp]) => [[id,jp],[en,jp]]));
classes.set('Tablets',classes.get('TowerAugmentation'));
names.Tablets = classes.get('Tablets');
const bases = [...new Set(items.flatMap(b => b.bases ?? []))].sort();
record('bases', bases.map(en => [en,en,byName.get(en)]));
record('classes', [...new Set(items.map(b => b.class))].map(en => [en,en,classes.get(en)]));
record('currency', types.filter(([id,en]) => id.startsWith('Metadata/Items/Currency/') &&
  /Orb|Essence|Omen|Rune|Bone|Jawbone|Collarbone|Rib|Vertebra/.test(en)));

// Match each language's stat line by its numeric condition and preserve parameter order.
const clean = s => s.replace(/\[([^\]|]+)\|([^\]]+)\]/g,'$2').replace(/\[([^\]]+)\]/g,'$1');
const norm = s => s.toLowerCase().replace(/\s+/g,' ').trim();
const lines = s => [...s.matchAll(/^\s*([#|\d! -]+)\s+"([^"]+)"/gm)].map(m => [m[1].trim(),clean(m[2])]);
const indexes = s => [...s.matchAll(/\{(\d+)[^}]*\}/g)].map(m=>m[1]).join(',');
const template = s => s.replace(/\{\d+(:\+d)?\}/g,(_,plus)=>plus?'+#':'#');
const stats = new Map();
for (const file of ['stat_descriptions','tablet_stat_descriptions','map_stat_descriptions','endgame_map_stat_descriptions']) {
for (const block of readFileSync(join(root,file+'.csd'),'utf16le').split(/^description\r?$/m)) {
  const parts = block.split(/\s+lang "/);
  const jp = parts.find(p => p.startsWith('Japanese"'));
  if (!jp) continue;
  const trans = new Map(lines(jp));
  for (const [cond,en] of lines(parts[0])) {
    const value = trans.get(cond);
    if (!value || indexes(value)!==indexes(en) || !ja(value)) continue;
    const key = norm(template(en));
    const entries = stats.get(key) ?? new Set();
    entries.add(template(value));
    stats.set(key,entries);
  }
}
}
function lookup(line) {
  const found = stats.get(norm(line));
  if (found?.size === 1) return [...found][0];
  const values = line.match(/#|\d+(?:\.\d+)?/g) ?? [];
  if (!values.length) return;
  const options = stats.get(norm(line.replace(/\d+(?:\.\d+)?/g,'#')));
  if (options?.size === 1) return [...options][0].replace(/#/g,()=>values.shift());
}
record('mods',mods.map(m=>{
  const parts = lookup(m.text) ? [lookup(m.text)] : m.text.split('\n').map(lookup);
  return [m.id,m.text,parts.every(Boolean) ? parts.join('\n') : null];
}));
const save = (name,data) => writeFileSync(join(import.meta.dirname,name),JSON.stringify(data,null,2)+'\n');
const tiers = new Set(mods.flatMap(m=>m.tiers.map(t=>t.name)));
const variants = new Map();
for (const [,en,jp] of pairs('Mods')) {
  if (!tiers.has(en) || !jp || !ja(jp)) continue;
  if (!variants.has(en)) variants.set(en,new Set());
  variants.get(en).add(jp);
}
save('affixes.json',Object.fromEntries([...variants].filter(([,v])=>v.size===1).map(([en,v])=>[en,[...v][0]])));
for(const [,en,jp] of types) {
  if (/^(Astrid|Uhtred|Serle|Thrud|Kolr|Katla|Vorana|Medved)'s |^(Runic|Celestial|Sovereign) Alloy$/.test(en) && ja(jp)) names[en]=jp;
}
save('names.json',Object.fromEntries(Object.entries(names).sort(([a],[b])=>a.localeCompare(b,'en'))));
save('coverage.json',{patch,counts,missing});
process.stdout.write(JSON.stringify(counts)+'\n');
