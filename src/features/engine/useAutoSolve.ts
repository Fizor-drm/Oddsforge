import { useEffect, useEffectEvent, useRef } from 'react';
import type { SolveRunner } from './useSolveRunner';

/** A manual solve (including an example) wins over the pending edit. */
export function useAutoSolve(signature: string, compute: () => void, runner: SolveRunner) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const requested = useRef('');
  const clear = () => { clearTimeout(timer.current); };
  const start = (key: string) => { clear(); requested.current = key; };
  const update = useEffectEvent(() => {
    if (requested.current === signature) return;
    if (runner.computing) runner.cancel();
    if (!signature) { requested.current = ''; return; }
    timer.current = setTimeout(compute, 450);
  });
  useEffect(() => {
    update();
    return clear;
  }, [signature]);
  return start;
}
