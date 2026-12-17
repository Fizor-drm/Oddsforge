import { EDIT_DELAY_MS } from './debounce';
import { useEffect, useEffectEvent, useRef } from 'react';
import type { SolveRunner } from './useSolveRunner';

/** A manual solve (including an example) wins over the pending edit. */
export function useManualSolve() {
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const requestedRef = useRef('');
  const clear = () => { clearTimeout(timerRef.current); };
  const start = (key: string) => { clear(); requestedRef.current = key; };
  return { start, timerRef, requestedRef, clear };
}
export function useAutoSolve(signature: string, compute: () => void, runner: SolveRunner, manual: ReturnType<typeof useManualSolve>) {
  const { timerRef, requestedRef } = manual;
  const update = useEffectEvent(() => {
    if (requestedRef.current === signature) return;
    if (runner.computing) { runner.cancel(); manual.start(""); }
    if (!signature) { manual.start(''); return; }
    timerRef.current = setTimeout(compute, EDIT_DELAY_MS);
  });
  useEffect(() => {
    update();
    const handle = timerRef.current;
    return () => clearTimeout(handle);
  }, [signature,timerRef]);
}
