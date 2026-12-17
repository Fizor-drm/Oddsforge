import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import process from 'node:process';
import {createHash} from 'node:crypto';

const read = file=>JSON.parse(readFileSync(file,'utf8'));
const patch=read('data/shipped-patch.json').patch;
const {items}=read('data/patches/'+patch+'/base_items.json');
const root=process.argv[2];
const table=name=>read(join(root,'viewdata/tables/English',name+'.json'));
const visuals=table('ItemVisualIdentity'), mods=table('Mods'), stats=table('Stats');
const byName=Object.groupBy(table('BaseItemTypes'),x=>x.Name);
const blocks=new Map();
for(const part of readFileSync(join(root,'stat_descriptions.csd'),'utf16le').split(/^description\r?$/m)){
  const key=part.match(/^\s*\d+ ([^\r\n]+)/)?.[1]?.trim();
  if(key) blocks.set(key,part.split(/\s+lang "/));
}
function line(block,values) {
  for(const m of block.matchAll(/^\s*([#|\d! -]+)\s+"([^"]+)"([^\r\n]*)/gm)){
    const conditions=m[1].trim().split(/\s+/);
    if(conditions.length!==values.length || !conditions.every((c,i)=>values[i].every(v=>{
      if(c==='#') return true;
      if(!c.includes('|')) return Number(c)===v;
      const [a,b]=c.split('|');
      return (a==='#'||v>=Number(a))&&(b==='#'||v<=Number(b));
    }))) continue;
    const format=m[3].trim();
    if(format && (values.length!==1 || !/^divide_by_one_hundred 1$/.test(format))) return;
    const text=m[2].replace(/\[([^\]|]+)\|([^\]]+)\]/g,'$2').replace(/\[([^\]]+)\]/g,'$1')
      .replace(/\{(\d+)(:\+d)?\}/g,(_,index,plus)=>{
        const [a,b]=(values[index]??[]).map(v=>format?v/100:v);
        return (plus&&a>=0?'+':'')+(a===b?String(a):a+'–'+b);
      });
    if(!/[{}]|undefined|\\n/.test(text)) return text;
  }
}
function describe(index) {
  const mod=mods[index], ids=[],values=[];
  for(let i=1;i<=8;i++){
    const stat=stats[mod['Stat'+i]];
    if(stat){ids.push(stat.Id);values.push(mod['Stat'+i+'Value']);}
  }
  const parts=blocks.get(ids.join(' '));
  if(!parts) return;
  const en=line(parts[0],values),ja=line(parts.find(p=>p.startsWith('Japanese"'))??'',values);
  if(en&&ja) return {en,ja};
}
const images={}, implicit={}, sources={}, fallback=[];
for (const group of items) for (const name of group.bases) {
  const key=group.id+'/'+name;
  const rows=byName[name].filter(r=>name!=='Energy Blade'||r.Id.includes(group.id.startsWith('OneHand')?'OneHandWeapons':'TwoHandWeapons'));
  const paths=new Set(rows.map(r=>visuals[r.ItemVisualIdentity]?.DDSFile?.toLowerCase()));
  const path=[...paths][0];
  if(paths.size===1 && path){
    const id='base-'+createHash('sha256').update(path).digest('hex').slice(0,16);
    sources[id]=path;
    images[key]=id;
  } else fallback.push(key);
  const common=rows[0]?.Implicit_Mods.filter(i=>rows.every(r=>r.Implicit_Mods.includes(i)))??[];
  const lines=common.filter(i=>mods[i].Stat1!==null).map(describe);
  if(lines.length && lines.every(Boolean)) implicit[key]=lines;
}
writeFileSync('src/art/base-art.json',JSON.stringify({patch,sources,images,fallback},null,2)+'\n');
writeFileSync(join(root,'implicit.json'),JSON.stringify({patch,implicit}));
