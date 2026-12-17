/** @jsxImportSource @/i18n */
import { language, translate } from '../i18n/locale';
import { useRef, useState } from 'react';
import { useWorkspace } from '../lib/workspace';
import { toExcludedKeys, useExclusions } from '../lib/currencyPrefs';
import type { Event } from '../../packages/chat/src/events';
import { screen } from './context';
import { ResultCard } from './ResultCard';
import './chat.css';

type Card = Extract<Event, {type: 'result'}>;
interface Exchange {
  calls: string[]; question: string; context?: ReturnType<typeof screen>; answer: string; cards: Card[]; notices: string[];
}
export default function Chat({ open }: { open: boolean }) {
  const current = screen(useWorkspace(), toExcludedKeys(useExclusions()));
  const [share, setShare] = useState(false);
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<Exchange[]>([]);
  const [status, setStatus] = useState('');
  const controller = useRef<AbortController | null>(null);

  async function send() {
    if (controller.current || !question.trim()) return;
    const job = new AbortController();
    controller.current = job;
    const exchange: Exchange = { calls: [], question, context: share ? current : undefined, answer: '', cards: [], notices: [] };
    const refresh = () => setHistory([{ ...exchange, cards: [...exchange.cards], notices: [...exchange.notices] }, ...history]);
    setQuestion('');
    setStatus('Waiting for AI…');
    refresh();
    try {
      const previous = history.filter(h => h.answer).slice(0,6).reverse()
        .map(h => ({ question: h.question.slice(0,3000), answer: h.answer.slice(0,3000) }));
      const response = await fetch('/api/chat', { method: 'POST', signal: job.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: (language() === "ja" ? translate("languagePrompt") : "Reply in English.") + "\n" + question, context: exchange.context, history: previous }) });
      if (!response.ok || !response.body) {
        exchange.notices.push(response.status === 429 ? 'Server busy. Try again shortly.' :
          'Request rejected. Shorten the question or clear the chat and retry.');
        return;
      }
      const stream = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = '';
      for (;;) {
        const { value, done } = await stream.read();
        if (done) break;
        const lines = (pending + value).split('\n');
        pending = lines.pop() ?? '';
        for (const line of lines) {
          const event = JSON.parse(line) as Event;
          if (event.type === 'running') { exchange.calls.push(event.text); setStatus('Running ' + event.text); }
          else if (event.type === 'result') {
            exchange.cards.push(event);
            setStatus('Waiting for AI…');
          } else if (event.type === 'answer') exchange.answer = event.text;
          else exchange.notices.push(event.text);
          refresh();
        }
      }
      if (!exchange.answer && !exchange.notices.length) throw new Error();
    } catch {
      exchange.notices.push(job.signal.aborted ? 'Stopped' : 'Local server unavailable. See README → Local AI chat.');
    } finally {
      controller.current = null;
      setStatus('');
      refresh();
    }
  }

  return <aside id="forge-chat" hidden={!open} aria-label="AI chat" className="of-chat container">
    <form onSubmit={e => { e.preventDefault(); void send(); }}>
      <textarea data-testid="chat-question" aria-label="Crafting question" value={question} rows={2} maxLength={8192}
        placeholder="Ask about a craft or paste an English item…" onChange={e => setQuestion(e.target.value)} />
      {status ? <button type="button" onClick={() => controller.current?.abort()}>Stop</button>
        : <button data-testid="chat-send" disabled={!question.trim()}>Ask AI</button>}
    </form>
    <div className="of-controls">
      {current && <label><input data-testid="share-context" type="checkbox" checked={share} onChange={e => setShare(e.target.checked)} /> Share current {('item' in current ? current.item.base : current.base)} setup</label>}
      <span>Sent to your provider with up to six previous exchanges.</span>
      <button disabled={!!status} onClick={() => setHistory([])}>Clear chat</button>
    </div>
    {share && current && <div className="forge-context">
      <span>{'item' in current ? current.item.base : current.base} · ilvl {'item' in current ? current.item.ilvl : current.ilvl}</span>
      {'budget_ex' in current && current.budget_ex !== undefined && <span>{current.budget_ex} ex</span>}
      <span>Excluded · {current.exclude_currencies.join(', ') || translate('None')}</span>
      {'pinned_ids' in current && <span>Pinned · {current.pinned_ids.join(', ') || translate('None')}</span>}
      {current.targets.map(t => <span key={t.mod_id}>{t.mod_id.split('/').pop()} T{t.tier_display}</span>)}
    </div>}
    {share && current && <details><summary>Preview shared setup</summary><pre>{JSON.stringify(current,null,2)}</pre></details>}
    <div role="status">{status}</div>
    {history.length > 0 && <div className="of-columns" key={history.length}>
      <section aria-label="AI explanation"><h2>AI explanation</h2>
        {history.map((h,i) => <div className="of-message" key={i}>
          <strong translate="no">{history.length-i} · {h.question}</strong>
          {h.context && <details><summary>Screen shared</summary><pre>{JSON.stringify(h.context,null,2)}</pre></details>}
          <details data-testid="tool-history" data-calls={JSON.stringify(h.calls)} data-limit-reached={h.notices.some(n=>n.startsWith('Turn limit reached'))}>
            <summary>Tool history · {h.calls.length} · {h.notices.some(n=>n.startsWith('Turn limit reached'))?'Limit reached':'No limit reported'}</summary>
            <ol>{h.calls.map((call,i)=><li key={i}>{i+1} · {call}</li>)}</ol>
          </details>
          {h.notices.map((n,j) => <p className="of-warning" key={j}>{n}</p>)}
          <p translate="no">{h.answer}</p>
        </div>)}
      </section>
      <section aria-label="Engine results"><h2>Engine results · authoritative values</h2>
        {history.map((h,i) => <div key={i}><b>{history.length-i} · {h.cards.length ? 'Tool output' : 'No tool results'}</b>
          {h.cards.map((c,j) => <ResultCard key={j} {...c} />)}</div>)}
      </section>
    </div>}
  </aside>;
}
