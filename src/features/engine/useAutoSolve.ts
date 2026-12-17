import { useEffect, useEffectEvent, useRef } from 'react';
import type { SolveRunner } from './useSolveRunner';

/** A manual solve (including an example) wins over the pending edit. */
export function useManualSolve() {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const requested = useRef('');
  const clear = () => { clearTimeout(timer.current); };
  const start = (key: string) => { clear(); requested.current = key; };
  return { start, timer, requested, clear };
}
export function useAutoSolve(signature: string, compute: () => void, runner: SolveRunner, manual: ReturnType<typeof useManualSolve>) {
  const { timer, requested } = manual;
  const update = useEffectEvent(() => {
    if (requested.current === signature) return;
    if (runner.computing) runner.cancel();
    if (!signature) { requested.current = ''; return; }
    timer.current = setTimeout(compute, 450);
  });
  useEffect(() => {
    update();
    const handle = timer.current;
    return () => clearTimeout(handle);
  }, [signature,timer]);
}
