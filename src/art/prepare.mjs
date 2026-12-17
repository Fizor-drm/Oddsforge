import { createHash } from 'node:crypto';
import { Buffer } from 'node:buffer';
import console from 'node:console';
const {fetch,AbortSignal} = globalThis;
// Only web-ready assets are referenced by the client.
import { readFile, mkdir, writeFile, access } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import process from 'node:process';

const root = process.env.ODDS_POE2;
const cache = 'src/art/cache';
const patch = JSON.parse(await readFile('data/shipped-patch.json','utf8')).patch;
const folder = join(cache,patch);
const sources = {
  Wands:'Weapons/OneHandWeapons/Wands/BaseTypes/Wand07',
  Sceptres:'Weapons/OneHandWeapons/Scepters/BaseTypes/Sceptre04',
  Staves:'Weapons/TwoHandWeapons/Staves/BaseTypes/Staff05',
  Quarterstaves:'Weapons/TwoHandWeapons/Warstaves/Warstaff05',
  Crossbows:'Weapons/TwoHandWeapons/Crossbows/2HCrossbow03',
  Bows:'Weapons/TwoHandWeapons/Bows/BaseTypes/Bow05',
  Daggers:'Weapons/OneHandWeapons/Daggers/BaseTypes/Dagger04',
  Spears:'Weapons/OneHandWeapons/OneHandSpears/1HSpear03',
  Foci:'Offhand/Foci/BaseTypes/Focus04',
  Amulets:'Amulets/BaseTypes/AmberAmulet',Rings:'Rings/BaseTypes/AmethystRing',
  Quivers:'Quivers/BaseTypes/QuiverBroadhead',Belts:'Belts/BaseTypes/Belt04',
  Bucklers:'Offhand/Shields/Buckler03',Tower_Shields:'Offhand/Shields/Tower03',
  Crest_Shields:'Offhand/Shields/Crest03',Targes:'Offhand/Shields/Shield03',
};
for (const [n,hand] of [[1,'OneHand'],[2,'TwoHand']]) {
  for (const kind of ['Mace','Sword']) {
    sources[hand+'_'+kind+'s']='Weapons/'+hand+'Weapons/'+hand+kind+'s/BaseTypes/'+n+'H'+kind+'04';
  }
}
for (const [part,prefix] of Object.entries({Boots:'Boots',Helmets:'Helmet',Body_Armours:'Body',Gloves:'Gloves'})) {
  for (const key of ['dex','str','int','str_dex','dex_int','str_int']) {
    const suffix = key==='str_int'?'IntStr':key.split('_').map(x=>x[0].toUpperCase()+x.slice(1)).join('');
    sources[part+'_'+key]='Armours/'+part.replace('_','')+'/BaseTypes/'+prefix+suffix+'04';
  }
}
const assets = Object.entries(sources).map(([name,path])=>[name,'Art/2DItems/'+path]);
for(const file of ['ItemsHeaderRareLeft','ItemsHeaderRareMiddle','ItemsHeaderRareRight','ItemsBackground2x3','InventoryTabSelected','BuySellTabInactiveMiddle']) {
  assets.push([file,'Art/Textures/Interface/2D/2DArt/UIImages/InGame/'+file]);
}
// Check the source bytes before applying the bundled Apache notices. A patch
// replacing either font needs a fresh review of its name table and licence.
const japanese = [
  ['notosanscjkjp-regular','Odds Noto JP','1eb44b7c923c0830ef19321601ad37037792b96ffcc289478dc49c5ce83a8ce6'],
  ['koruri-regular','Odds Koruri','bb26bde06a30ec071a3b2d4a9a74132f261ce64e69f7845ff9c26eeba4d32d5d'],
];
async function clientFonts(loader) {
  for (const [file,,hash] of japanese) {
    const out=join(folder,file+'.woff2');
    if (await access(out).then(()=>true,()=>false)) continue;
    try {
      const bytes=await loader.getFileContents('art/2dart/fonts/'+file+'.ttf');
      if (createHash('sha256').update(bytes).digest('hex')!==hash) {
        console.warn('Unverified font version, skipping',file);
        continue;
      }
      const input=join(folder,file+'.ttf');
      await writeFile(input,bytes);
      const run=spawnSync('uv',['run','--with','fonttools[woff]==4.60.1','python','src/art/webfont.py',input,out],{stdio:'inherit'});
      if(run.status!==0) console.warn('Could not convert',file);
    } catch {console.warn('Unavailable font',file);}
  }
}
async function generate() {
  await mkdir(folder,{recursive:true});
  const require = createRequire(resolve(process.env.ODDS_ART_TOOLS??'.','package.json'));
  const { FileLoader } = await import(pathToFileURL(require.resolve('pathofexile-dat/bundles.js')).href);
  const loader = await FileLoader.create({fetchFile:name=>readFile(join(root,'Bundles2',name))});
  await clientFonts(loader);
  const implicit = await readFile(join(process.env.ODDS_ART_TOOLS??'.','implicit.json'),'utf8').catch(()=>null);
  if (implicit && JSON.parse(implicit).patch===patch) await writeFile(join(folder,'implicit.json'),implicit);
  const bases = JSON.parse(await readFile('src/art/base-art.json','utf8'));
  if (bases.patch===patch) {
    for (const [key,path] of Object.entries(bases.sources)) assets.push([key,path.replace(/\.dds$/i,'')]);
  }
  const convert = [];
  let index = 0;
  async function worker() {
    while(index<assets.length) {
      const [name,path] = assets[index++];
      const png=join(folder,name+'.png');
      if(await access(png).then(()=>true,()=>false)) continue;
      if (!name.startsWith("base-")) try {
        const r = await fetch('https://web.poecdn.com/image/'+path+'.png',{signal:AbortSignal.timeout(3500)});
        if(r.ok && r.headers.get('content-type')?.startsWith('image/png')) {
          const bytes = Buffer.from(await r.arrayBuffer());
          if (bytes.readUInt32BE()===0x89504e47) { await writeFile(png,bytes); continue; }
        }
      } catch { /* The local client also works offline. */ }
      const data = await loader.tryGetFileContents(path.toLowerCase()+'.dds').catch(()=>null);
      if (!data) {console.warn('Unavailable art:',name);continue;}
      await writeFile(join(folder,name+'.dds'),data);
      convert.push(name);
    }
  }
  await Promise.all(Array.from({length:4},worker));
  if (convert.length) {
    const result=spawnSync('uv',['run','--with','pillow==13.0.0','python','src/art/convert.py',folder,...convert],{stdio:'inherit'});
    if(result.status!==0) console.warn('Texture conversion incomplete. Using CSS fallbacks.');
  }
}
if(root) await generate().catch(()=>console.warn('Game assets unavailable. Using cached images or CSS.'));

// Keep the original WOFF bytes intact. Inline them into the built stylesheet because
// the local chat server serves woff2 only. No external connection from the browser.
async function prepareFonts() {
  await mkdir(cache,{recursive:true});
  const rules = await Promise.all(['regular','smallcaps'].map(async style=>{
    const file = 'fontin-'+style+'-webfont.woff';
    const path = join(cache,file);
    try {
      let bytes = await readFile(path).catch(()=>null);
      if (!bytes) {
        const response = await fetch('https://web.poecdn.com/font/'+file,{signal:AbortSignal.timeout(8000)});
        if(!response.ok) return '';
        bytes=Buffer.from(await response.arrayBuffer());
        if(bytes.subarray(0,4).toString()!=='wOFF') return '';
        await writeFile(path,bytes);
      }
      const name = style==='regular'?'Fontin':'Fontin SmallCaps';
      return '@font-face{font-family:"'+name+'";src:url(data:font/woff;base64,'+bytes.toString('base64')+') format("woff");font-display:swap}';
    } catch {return '';}
  }));
  for (const [file,name] of japanese) {
    if (!await access(join(folder,file+'.woff2')).then(()=>true,()=>false)) continue;
    rules.push('@font-face{font-family:"'+name+'";src:url("./'+patch+'/'+file+'.woff2") format("woff2");font-display:swap;unicode-range:U+2E80-9FFF,U+F900-FAFF,U+FE30-FE4F,U+FF00-FFEF,U+20000-2FFFF}');
  }
  await writeFile(join(cache,'fonts.css'),rules.join('\n'));
}
await prepareFonts().catch(()=>console.warn('Using fallback typography.'));
