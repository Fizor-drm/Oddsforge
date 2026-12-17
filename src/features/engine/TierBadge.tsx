/** @jsxImportSource @/i18n */
export default function TierBadge({tier, goal, held=false, orBetter=false}:{tier:number;orBetter?:boolean;goal?:number;held?:boolean}) {
  const match = held && goal!==undefined ? tier<=goal : undefined;
  return <span className="tier-reading" data-tier={tier} data-in-range={match}>
    <b className="tier-badge" data-grade-tier={tier<=2?'gold':tier<=5?'blue':'silver'} translate="no">T{tier}{orBetter?'+':''}</b>
    {goal!==undefined && <small>Goal tier {goal===1?'T1':'T1–T'+goal}
      {match!==undefined && <span> · {match?'In range':'Outside range'}</span>}
    </small>}
  </span>;
}
