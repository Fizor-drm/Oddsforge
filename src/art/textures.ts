import catalog from './base-art.json';
import {patch} from '../../data/shipped-patch.json';
import type { CSSProperties } from 'react';

const files = import.meta.glob<string>('./cache/*/*.png',{eager:true,query:'?url',import:'default'});
const asset = (name:string) => files['./cache/'+patch+'/'+name+'.png'];
const mapped:Record<string,string> = catalog.patch===patch ? catalog.images : {};
export const namedIcon = (key:string) => mapped[key] ? asset(mapped[key]) : undefined;
type Descriptions = Record<string,{en:string;ja:string}[]>;
const implicit = import.meta.glob<Descriptions>('./cache/*/implicit.json',{eager:true,import:'implicit'});
export const baseEffects = implicit['./cache/'+patch+'/implicit.json']??{};
export const icon = (id:string,category:string) => asset(id) ?? asset(category);
export const textures = Object.fromEntries(['ItemsHeaderRareLeft','ItemsHeaderRareMiddle','ItemsHeaderRareRight',
  'ItemsBackground2x3','InventoryTabSelected','BuySellTabInactiveMiddle'].map(name=>
  ['--'+name,asset(name)?'url("'+asset(name)+'")':'none'])) as CSSProperties;

import.meta.glob('./cache/fonts*.css',{eager:true});
