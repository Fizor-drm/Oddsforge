import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { shownRange } from '../refresh/displayUnits.mjs';
import process from 'node:process';
import { cleanText, attributeTag, CATEGORY_CLASS, pickVariant } from '../refresh/variants.mjs';

const [, , dir, build, date] = process.argv;
assert(dir && /^\d+$/.test(build) && /^\d{4}-\d{2}-\d{2}$/.test(date), 'audit.mjs EXPORT_DIR STEAM_BUILD YYYY-MM-DD');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const table = name => json(join(dir, 'tables', name + '.json'));
const patch = json('data/shipped-patch.json').patch;
const folder = 'data/patches/' + patch;
const mods = json(folder + '/mods.json').mods;
const bases = json(folder + '/base_items.json').items;
const raw = table('Mods');
const variants = json(join(dir, 'semantic/mods_by_base.json'));
const source = { patch, build, date, tool: 'ggpk-explorer v1.17.8',
  schema: createHash('sha256').update(readFileSync(join(dir, 'schema.min.json'))).digest('hex'),
  tables: ['Mods', 'BaseItemTypes', 'EssenceMods', 'EssenceTargetItemCategories', 'ConquerorsCurrencyTypes', 'mods_by_base'] };
const save = (key, data) => writeFileSync('data/oddsforge/' + key + '.json',
  JSON.stringify({ source, ...data }, null, 2) + '\n');
const index = new Map(mods.map(x => [x.id, x]));
const affixes = raw.filter(x => ['PREFIX', 'SUFFIX'].includes(x.GenerationType?.Id));
const normal = affixes.filter(x => x.Domain?.Id === 'ITEM');
const spawn = (row, tags) => row.SpawnWeight_Values[row.SpawnWeight_Tags.Ids.findIndex(t => tags.includes(t))] ?? 0;
const values = normal.flatMap(x => x.SpawnWeight_Values);
assert(values.every(x => x === 0 || x === 1), 'Recheck newly available client weights');
const counts = Object.fromEntries(Object.entries(Object.groupBy(values, String)).map(([k,v]) => [k,v.length]));
const estimates = [];
const missing = [];
const additions = {};
const semantic = json(join(dir, 'semantic/mods.json'));
const byId = new Map(raw.map(x => [x.Id,x]));
const baseTypes = table('BaseItemTypes');
const names = new Map(baseTypes.map(x => [x.Id, x.Name]));
const essenceClasses = new Map(table('EssenceTargetItemCategories').map(x => [x.Id, x.ItemClasses.Ids]));
const essenceMods = table('EssenceMods');
const ids = (base, pool) => Object.values(base.pools[pool]).flat().map(id => index.get(id));
const stats = row => Array.from({length: 8}, (_, i) => row['Stat' + (i+1)]?.Id).filter(Boolean);
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const match = (x, t, row) => x.type === row.GenerationType.Id.toLowerCase() &&
  t.ilvl === row.Level && t.name === (row.Name || row.Id) && same(t.stats, stats(row));
for (const base of bases) {
  const cls = CATEGORY_CLASS[base.category];
  if (!cls) { assert(base.id.startsWith('Tablets_')); continue; }
  const variant = pickVariant(variants, cls, attributeTag(base.id, cls));
  const element = base.id.match(/^(?:Wands|Staves)_(\w+)$/)?.[1];
  const sig = element ? Object.keys(variants[cls]).find(s => s.includes(element + '_implicit_skill')) : variant.sig;
  const tags = sig.split(',');
  const pool = ids(base, 'normal');
  const eligible = normal.filter(r => spawn(r, tags) > 0);
  for (const x of pool) {
    if (x.rune || !x.id.startsWith(base.id + '/')) continue;
    for (const t of x.tiers.filter(y => y.weightSource === 'placeholder:no-counterpart')) {
      const rows = eligible.filter(r => match(x,t,r));
      assert.equal(rows.length, 1, x.id + ' ' + t.name);
      const row = rows[0];
      assert.equal(row.GenerationWeight_Values.length, 0);
      assert(row.Families.Ids.includes(x.family), x.id);
      assert.deepEqual(t.ranges, t.stats.map((key, i) => shownRange(key, row['Stat' + (i+1) + 'Value'])), x.id);
      const candidates = pool.filter(y => !y.rune && y.source === 'normal' && y.type === x.type)
        .flatMap(y => y.tiers).filter(v => v.weight > 1 && !v.weightSource?.startsWith('placeholder:')
          && Math.abs(v.ilvl - t.ilvl) <= 5);
      const inferred = candidates.filter(v => v.weightSource?.startsWith('inferred:')).length;
      const sample = candidates.map(v => v.weight).sort((a,b) => a-b);
      const n = sample.length;
      const weight = n < 5 ? null : (sample[Math.floor((n-1)/2)] + sample[Math.floor(n/2)]) / 2;
      estimates.push({ id: x.id, type: x.type, family: x.family, name: t.name, ilvl: t.ilvl, ranges: t.ranges,
        client: row.Id, n, inferred, min: sample[0], max: sample.at(-1), weight });
    }
  }
  for (const row of eligible) {
    if (!pool.some(x => x.tiers.some(t => match(x,t,row)))) missing.push([base.id,'normal',row.Id]);
  }
  const abyss = ids(base,'desecrated');
  for (const row of affixes.filter(r => r.Domain?.Id === 'UNVEILED' && spawn(r,tags) > 0)) {
    const info = semantic[row.Id];
    const text = cleanText(info.text);
    const type = info.generation_type;
    const family = info.groups[0];
    const ranges = info.stats.filter(s => s.min !== s.max).map(s =>
      s.max < 0 ? [-s.max, -s.min] : [s.min, s.max]);
    if (abyss.some(x => x.type === type && (x.text === text || (x.family === family &&
      x.tiers.some(t => t.name === row.Name && t.ilvl === row.Level && same([...t.ranges].sort(), [...ranges].sort())))))) continue;
    const boss = row.SpawnWeight_Tags.Ids.filter(t => /^(amanamu|ulaman|kurgal)_mod$/.test(t));
    assert(family && text && boss.length === 1 && row.Level && type === 'suffix', row.Id);
    additions[row.Id] ??= { family, families: info.groups, text, tags: boss, name: row.Name, ilvl: row.Level, ranges, bases: [] };
    additions[row.Id].bases.push(base.id);
  }
  const itemClass = baseTypes.find(t => variants[cls][sig].bases.includes(t.Id))?.ItemClass?.Id;
  assert(itemClass, base.id);
  const forced = ids(base, 'essence');
  for (const e of essenceMods.filter(e => essenceClasses.get(e.TargetItemCategory.Id).includes(itemClass))) {
    for (const id of e.Mod ? [e.Mod.Id] : e.OutcomeMods.Ids ?? []) {
      const currency = names.get(e.Essence.Id);
      const name = e.Essence.Id.includes('CurrencyCorrupted') ? 'Perfect ' + currency : currency;
      const existing = forced.flatMap(x => x.tiers).filter(t => t.name.replaceAll("'", "") === name.replaceAll("'", ""));
      if (existing.some(t => t.codes?.includes(id))) continue;
      if (existing.length && !existing.some(t => t.codes?.length)) continue;
      if (!e.Mod && !spawn(byId.get(id), tags)) continue;
      const reason = !e.Mod ? 'conditional-outcome' : existing.length ? 'tier-code-conflict' : 'unmapped-force';
      missing.push([base.id, currency, id, reason]);
    }
  }
}
const weaponRange = raw.filter(r => r.Stat1?.Id === 'local_+%_weapon_range').map(r => ({
  id: r.Id, generation: r.GenerationType.Id, range: r.Stat1Value,
  bases: baseTypes.filter(t => t.Implicit_Mods.Ids?.includes(r.Id)).map(t => t.Name),
}));
const trigger = byId.get('ConquerorsGrantsTriggerImpalingBladeOnHeavyStun1');
const bloodmark = table('ConquerorsCurrencyTypes').find(x => x.Name.includes('Bloodmark') &&
  x.ItemClasses.Ids.includes('Two Hand Sword'));
const impaling = { id: trigger.Id, domain: trigger.Domain.Id, generation: trigger.GenerationType.Id,
  ilvl: trigger.Level, tags: trigger.SpawnWeight_Tags.Ids.filter((_,i) => trigger.SpawnWeight_Values[i] > 0),
  weaponBloodmark: cleanText(bloodmark.Name), currency: baseTypes[bloodmark._0.RowIndex].Name };
console.log(counts, estimates.length, estimates.filter(e => !e.weight).length);
save('weights', { counts, estimates });
save('abyss', { additions });
save('missing', { impaling, weaponRange, missing });
