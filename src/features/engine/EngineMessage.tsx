/** @jsxImportSource @/i18n */
import {language,translate} from '../../i18n/locale';

export function EngineMessage({message,code}:{message:string;code?:string}) {
  if(language()!=='ja') return <>{code && <span>{code} · </span>}{message}</>;
  const translated=translate(message);
  const key = code || (/fractured/i.test(message)?'Fracture conflict':
    /family/i.test(message)?'MOD_GROUP_CONFLICT':
    /item level|ilvl/i.test(message)?'ILVL_TOO_LOW':
    /cannot load|load |fetch|HTTP/i.test(message)?'Load failed':
    /timeout|time limit/i.test(message)?'SEARCH_TIMEOUT':
    /price/i.test(message)?'MISSING_PRICE':'Check calculation inputs');
  return <>
    {code && <span translate="no">{code} · </span>}
    {translated!==message?translated:translate(key)}
    <details><summary>Original message</summary><span translate="no">{message}</span></details>
  </>;
}
