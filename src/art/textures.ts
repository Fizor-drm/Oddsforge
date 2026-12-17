import {patch} from '../../data/shipped-patch.json';
import type { CSSProperties } from 'react';

const files = import.meta.glob<string>('./cache/*/*.png',{eager:true,query:'?url',import:'default'});
const asset = (name:string) => files['./cache/'+patch+'/'+name+'.png'];
export const icon = (id:string,category:string) => asset(id) ?? asset(category);
export const textures = Object.fromEntries(['ItemsHeaderRareLeft','ItemsHeaderRareMiddle','ItemsHeaderRareRight',
  'ItemsBackground2x3','InventoryTabSelected','BuySellTabInactiveMiddle'].map(name=>
  ['--'+name,asset(name)?'url("'+asset(name)+'")':'none'])) as CSSProperties;

import.meta.glob('./cache/fonts*.css',{eager:true});
