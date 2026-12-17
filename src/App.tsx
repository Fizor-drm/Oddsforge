/** @jsxImportSource @/i18n */
import fontNotice from './art/font-licenses.html?url';
import { textures } from './art/textures';
import { language, setLanguage } from './i18n/locale';
import React, { Suspense, lazy, useState } from 'react';
import { Toaster } from './components/ui/toaster';
import EngineLab from './features/engine/EngineLab';
import ReportProblem, { DISCORD_URL, PANEL_ID } from './features/engine/ReportProblem';
import RateApp, { RATE_PANEL_ID } from './features/engine/RateApp';
import WhatNext, { WHAT_NEXT_PANEL_ID } from './features/engine/WhatNext';
// Read from the manifest rather than restated here, because the two HAVE drifted: for three commits
// around `d866713` the header told users 0.5.9 while the package — which is what the release workflow
// tags and names its artifact from — said 0.9.0. A hardcoded string makes the version a player sees
// the one thing in a release that nothing checks. Vite emits JSON named exports as individual
// bindings, so this inlines the string; the manifest itself is not in the bundle (verified).
import { version } from '../package.json';
import { useIsGuide } from './lib/guideRoute';
import LeagueNotice from './features/engine/LeagueNotice';
import notices from '../data/notice.json';

const Chat = lazy(() => import('./chat/Chat'));

// The guide is ~30 kB of prose that most visits never open, and the entry chunk is the thing
// `preloadPatchData` exists to keep small — so it loads on demand, like the Sentry SDK.
const GuidePage = lazy(() => import('./features/guide/GuidePage'));

/** Shared chip styling for the header actions — one place, so they can't drift apart. */
const CHIP = 'flex items-center gap-1.5 px-2 sm:px-3 py-2 rounded-md border transition-all cursor-pointer '
  + 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

// Open a link in a new tab. This used to route through an Electron bridge when one was present; the
// app ships as a web page only now, so there is just the one path.
const openExternalLink = (url: string) => {
  window.open(url, '_blank', 'noopener,noreferrer');
};

export default function App() {
  const [locale, setLocale] = useState(language);
  const [chat, setChat] = useState(false);
  React.useEffect(() => {
    const refresh = () => setLocale(language());
    function close(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const panel = (event.target as HTMLElement)?.closest?.('details[open]');
      if (panel) { panel.removeAttribute('open'); panel.querySelector('summary')?.focus(); }
      else setChat(false);
    }
    window.addEventListener('forge-restore',refresh);
    window.addEventListener('keydown',close);
    return () => {
      window.removeEventListener('forge-restore',refresh);
      window.removeEventListener('keydown',close);
    };
  },[]);
  const local = !!document.querySelector('meta[name=odds-chat]');
  const [reporting, setReporting] = useState(false);
  const [rateOpen, setRateOpen] = useState(false);
  const [nextOpen, setNextOpen] = useState(false);
  const showGuide = useIsGuide();
  return (
    <div style={textures} className="forge-app text-foreground bg-background">
      <header className="forge-header">
        <h1>
          <svg width="36" height="36" viewBox="0 0 40 40" aria-hidden="true" fill="currentColor">
            <path d="M20 1 39 20 20 39 1 20Z" fill="none" stroke="currentColor"/>
            <path d="M7 15h24l-1 5h-5l-3 4 5 4H13l5-4-2-4q-6 0-9-5M20 6l3 5-3 2-3-2z"/>
          </svg>Oddsforge
        </h1>
        <div id="forge-meta" />
        <select data-testid="language" aria-label="Language" translate="no" value={locale} onChange={e => {
          setLanguage(e.target.value);
          setLocale(language());
        }}>
          <option value="ja">日本語</option><option value="en">English</option>
        </select>
        {local && <button data-testid="chat-toggle" aria-controls="forge-chat" className="forge-ai" aria-expanded={chat} onClick={() => setChat(!chat)}>AI chat</button>}
      </header>
      {local && <Suspense fallback={null}><Chat open={chat} /></Suspense>}

      <main className={showGuide ? "container py-3 px-3" : "forge-main"}>
        {/* Above the guide and the lab alike, so it shows on every tab and on the guide page. Turned on
            and off in data/notice.json (LeagueNotice). */}
        <LeagueNotice />
        <LeagueNotice notice={notices.update} />
        {showGuide && (
          <Suspense fallback={<p className="text-xs text-muted-foreground">Loading the guide…</p>}>
            <GuidePage />
          </Suspense>
        )}
        {/* HIDDEN, never unmounted. A computed plan and an in-flight Web Worker solve live in
            EngineLab's state, so unmounting it to show the guide would throw away a solve that may
            have been running for minutes — for the sake of reading a paragraph.

            Attribute AND class, saying the same thing twice on purpose: the attribute is what the
            browser's UA stylesheet and jsdom both honour (so `toBeVisible()` means something in the
            tests), and Tailwind's utility is the guard in case a stylesheet ever overrides
            `[hidden]`. Nothing else on this element sets `display`, so they cannot disagree. */}
        <div hidden={showGuide} className={showGuide ? 'hidden' : undefined}>
          <div className="forge-lab">
            <RateApp version={version} open={rateOpen} onClose={() => setRateOpen(false)} />
            <WhatNext version={version} open={nextOpen} onClose={() => setNextOpen(false)} />
            <ReportProblem version={version} open={reporting} onClose={() => setReporting(false)} />
            <EngineLab />
          </div>
        </div>
      </main>

      <footer className="forge-footer">
        <span>POE2_HTC by Dboire · AGPL-3.0 · Not affiliated with Grinding Gear Games</span>
        <span>Fontin © Jos Buivenga / exljbris · <a href={fontNotice} target="_blank" rel="noopener noreferrer">Noto Sans CJK JP / Koruri · Apache 2.0</a></span>
        <span>Game art © Grinding Gear Games · Non-commercial fan project</span>
          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 text-xs text-muted-foreground">
            <button
              onClick={() => openExternalLink('https://github.com/Dboire9')}
              className="hidden sm:flex items-center gap-2 hover:text-primary transition-colors cursor-pointer bg-transparent border-none"
              aria-label="Created by Dboire — open the author's GitHub profile"
            >
              <span className="text-xs uppercase tracking-wider opacity-70 hidden lg:inline">Created by</span>
              <span className="font-medium text-sm">Dboire</span>
            </button>
            {/* The ask, first and warmest: a rating is the cheapest help a player can give, and the
                panel says so. No email, no name — see RateApp and api/feedback.ts. */}
            <button
              onClick={() => setRateOpen((o) => !o)}
              className={`${CHIP} bg-pink-500/15 hover:bg-pink-500/25 border-pink-500/40 hover:border-pink-500/60 text-foreground`}
              aria-label="Rate the app"
              aria-expanded={rateOpen}
              aria-controls={RATE_PANEL_ID}
            >
              <span aria-hidden="true">💛</span>
              <span className="hidden sm:inline">Rate the app</span>
            </button>
            {/* The other half of the ask: not how the app is, but what it should do next — the player's
                own words, to the same inbox (WhatNext, api/feedback.ts). */}
            <button
              onClick={() => setNextOpen((o) => !o)}
              className={`${CHIP} bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/30 hover:border-emerald-500/50`}
              aria-label="What do you want next?"
              aria-expanded={nextOpen}
              aria-controls={WHAT_NEXT_PANEL_ID}
            >
              <span aria-hidden="true">💡</span>
              <span className="hidden sm:inline">What next?</span>
            </button>
            <button
              onClick={() => setReporting((r) => !r)}
              className={`${CHIP} bg-red-500/10 hover:bg-red-500/20 border-red-500/30 hover:border-red-500/50`}
              aria-label="Report a problem"
              aria-expanded={reporting}
              aria-controls={PANEL_ID}
            >
              <span aria-hidden="true">🐛</span>
              <span className="hidden sm:inline">Report a problem</span>
            </button>
            <button
              onClick={() => openExternalLink(DISCORD_URL)}
              className={`${CHIP} bg-indigo-500/10 hover:bg-indigo-500/20 border-indigo-500/30 hover:border-indigo-500/50`}
              aria-label="Join the Discord community"
            >
              <span aria-hidden="true">💬</span>
              <span className="hidden sm:inline">Discord</span>
            </button>
            <button
              onClick={() => openExternalLink('https://buymeacoffee.com/dboire')}
              className={`${CHIP} bg-yellow-500/10 hover:bg-yellow-500/20 border-yellow-500/30 hover:border-yellow-500/50`}
              aria-label="Support the project"
            >
              <span aria-hidden="true">☕</span>
              <span className="hidden lg:inline">Support</span>
            </button>
            <button
              onClick={() => openExternalLink('https://github.com/Dboire9/POE2_HTC')}
              className={`${CHIP} bg-primary/10 hover:bg-primary/20 border-primary/30 hover:border-primary/50`}
              aria-label={`Version ${version} — open the project on GitHub`}
            >
              <span className="font-mono font-semibold leading-none">v{version}</span>
              <span className="opacity-30 leading-none hidden lg:inline">|</span>
              <span className="hidden lg:inline">⭐ Star &amp; Contribute</span>
            </button>
          </div>
      </footer>
      <Toaster />
    </div>
  );
}
