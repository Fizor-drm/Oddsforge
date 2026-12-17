// Fontin's text figures are proportional even with tnum. Allocate a fixed cell
// per digit in numeric columns while preserving the original string and font.
export function Digits({value}:{value:string|number}) {
  const text = String(value);
  return <span className="digit-line" data-value={text}>{[...text].map((c,i)=>
    /[0-9]/.test(c) ? <span key={i} className="digit-cell">{c}</span>:c)}</span>;
}
