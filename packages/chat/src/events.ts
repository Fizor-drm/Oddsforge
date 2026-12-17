import type { Response } from '../../craft-service/src/service.ts';

export type Event =
  | { type: 'running' | 'notice' | 'answer' | 'error'; text: string }
  | { type: 'result'; name: string; value: Response };
