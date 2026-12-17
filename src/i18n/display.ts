import { Fragment } from 'react';
import { language, official, translate } from './locale';

// Translate presentation strings at the JSX boundary. Never rewrite DOM nodes, form
// values, event parameters, IDs, engine objects, pasted items or serialized responses.
function visible(value: unknown): unknown {
  if (typeof value === 'string') return translate(value);
  if (Array.isArray(value)) return value.map(visible);
  return value;
}
export function display(type: unknown, props: unknown) {
  if (language() !== 'ja' || (typeof type !== 'string' && type !== Fragment) ||
      !props || typeof props !== 'object' || type === 'pre' || type === 'code') return props;
  const p: Record<string,unknown> = { ...props };
  if (p.translate === 'no') return props;
  for (const attr of ['title','aria-label','placeholder','alt']) {
    if (typeof p[attr] === 'string') p[attr] = translate(p[attr]);
  }
  if (typeof p.children === 'string' && official(p.children)) p.title = p.children;
  if ('children' in p) p.children = visible(p.children);
  return p;
}
